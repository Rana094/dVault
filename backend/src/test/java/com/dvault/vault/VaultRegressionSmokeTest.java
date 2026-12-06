package com.dvault.vault;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.dvault.storage.LocalStorageProvider;
import com.dvault.user.UserAccountRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class VaultRegressionSmokeTest {
    @TempDir static Path storageDir;

    @DynamicPropertySource
    static void storageProps(DynamicPropertyRegistry registry) {
        registry.add("dvault.storage.mode", () -> "local");
        registry.add("dvault.storage.local.root-dir", () -> storageDir.toAbsolutePath().toString());
        registry.add("spring.datasource.hikari.maximum-pool-size", () -> "2");
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired FilePermissionRepository permissions;
    @Autowired VaultFileRepository files;
    @Autowired VaultFolderRepository folders;
    @Autowired UserAccountRepository users;

    @BeforeEach
    @AfterEach
    void resetState() {
        permissions.deleteAllInBatch();
        files.deleteAllInBatch();
        folders.deleteAllInBatch();
        users.deleteAll();
    }

    private record SessionClient(MockHttpSession session, String header, String token) {}

    private SessionClient refreshCsrf(MockHttpSession session) throws Exception {
        var res = mvc.perform(get("/api/auth/csrf").session(session)).andExpect(status().isOk()).andReturn();
        var json = mapper.readTree(res.getResponse().getContentAsString());
        return new SessionClient((MockHttpSession) res.getRequest().getSession(),
                json.get("headerName").asText(), json.get("token").asText());
    }

    private SessionClient registerAndLogin(String email) throws Exception {
        var anon = refreshCsrf(new MockHttpSession());
        String creds = mapper.writeValueAsString(Map.of("email", email, "password", "demo-vault-password-123"));
        mvc.perform(post("/api/auth/register").session(anon.session()).header(anon.header(), anon.token())
                        .contentType("application/json").content(creds))
                .andExpect(status().isCreated());
        mvc.perform(post("/api/auth/login").session(anon.session()).header(anon.header(), anon.token())
                        .contentType("application/json").content(creds))
                .andExpect(status().isOk());
        return refreshCsrf(anon.session());
    }

    @Test
    void endToEndVaultRegressionUploadDownloadFolderNavigationAndPersistence() throws Exception {
        SessionClient owner = registerAndLogin("smoke-owner@example.com");
        SessionClient grantee = registerAndLogin("smoke-grantee@example.com");

        var rootRes = mvc.perform(post("/api/folders").session(owner.session()).header(owner.header(), owner.token())
                        .contentType("application/json").content("{\"name\":\"Demo\",\"moveToRoot\":false}"))
                .andExpect(status().isCreated()).andReturn();
        long rootId = mapper.readTree(rootRes.getResponse().getContentAsString()).get("id").asLong();

        var subRes = mvc.perform(post("/api/folders").session(owner.session()).header(owner.header(), owner.token())
                        .contentType("application/json")
                        .content(mapper.writeValueAsString(Map.of("name", "Specs", "parentId", rootId, "moveToRoot", false))))
                .andExpect(status().isCreated()).andReturn();
        long subId = mapper.readTree(subRes.getResponse().getContentAsString()).get("id").asLong();

        mvc.perform(get("/api/folders").param("parentId", String.valueOf(subId)).session(owner.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.breadcrumbs[0].name").value("Demo"))
                .andExpect(jsonPath("$.breadcrumbs[1].name").value("Specs"));

        byte[] payload = "dVault-end-to-end-binary-check-0123456789".getBytes(StandardCharsets.UTF_8);
        byte[] expectedDigest = MessageDigest.getInstance("SHA-256").digest(payload);
        var part = new MockMultipartFile("file", "release-spec.txt", "text/plain", payload);

        var uploadRes = mvc.perform(multipart("/api/files").file(part).param("folderId", String.valueOf(subId))
                        .session(owner.session()).header(owner.header(), owner.token()))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.folderId").value(subId))
                .andReturn();
        long fileId = mapper.readTree(uploadRes.getResponse().getContentAsString()).get("id").asLong();

        var pendingDownload = mvc.perform(get("/api/files/" + fileId + "/download").session(owner.session()))
                .andExpect(request().asyncStarted())
                .andReturn();
        byte[] downloaded = mvc.perform(asyncDispatch(pendingDownload))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, org.hamcrest.Matchers.containsString("attachment")))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andReturn().getResponse().getContentAsByteArray();
        assertArrayEquals(expectedDigest, MessageDigest.getInstance("SHA-256").digest(downloaded));

        mvc.perform(post("/api/files/" + fileId + "/permissions").session(owner.session()).header(owner.header(), owner.token())
                        .contentType("application/json").content("{\"email\":\"smoke-grantee@example.com\"}"))
                .andExpect(status().isCreated());

        var pendingShared = mvc.perform(get("/api/shared-files/" + fileId + "/download").session(grantee.session()))
                .andExpect(request().asyncStarted())
                .andReturn();
        byte[] sharedBytes = mvc.perform(asyncDispatch(pendingShared))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();
        assertArrayEquals(payload, sharedBytes);

        String objectKey = files.findById(fileId).orElseThrow().getObjectKey();
        var restarted = new LocalStorageProvider(storageDir, 26_214_400L);
        try (InputStream persisted = restarted.get(objectKey)) {
            assertArrayEquals(payload, persisted.readAllBytes());
        }

        mvc.perform(delete("/api/files/" + fileId).session(owner.session()).header(owner.header(), owner.token()))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/folders/" + subId).session(owner.session()).header(owner.header(), owner.token()))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/folders/" + rootId).session(owner.session()).header(owner.header(), owner.token()))
                .andExpect(status().isNoContent());
    }
}
