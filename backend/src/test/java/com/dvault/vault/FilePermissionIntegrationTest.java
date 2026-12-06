package com.dvault.vault;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.dvault.auth.AuthRequests;
import com.dvault.auth.RegistrationService;
import com.dvault.security.AccountPrincipal;
import com.dvault.user.UserAccountRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class FilePermissionIntegrationTest {
    @TempDir static Path storageDir;

    @DynamicPropertySource
    static void storageProps(DynamicPropertyRegistry registry) {
        registry.add("dvault.storage.mode", () -> "local");
        registry.add("dvault.storage.local.root-dir", () -> storageDir.toAbsolutePath().toString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired FilePermissionRepository permissions;
    @Autowired VaultFileRepository files;
    @Autowired UserAccountRepository users;
    @Autowired RegistrationService registration;

    AccountPrincipal owner;
    AccountPrincipal grantee;
    AccountPrincipal outsider;

    @BeforeEach
    void setupAccounts() {
        permissions.deleteAllInBatch();
        files.deleteAllInBatch();
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("perm-owner@example.com", "test-only-password"));
        registration.register(new AuthRequests.Credentials("perm-grantee@example.com", "test-only-password"));
        registration.register(new AuthRequests.Credentials("perm-outsider@example.com", "test-only-password"));
        owner = new AccountPrincipal(users.findByEmail("perm-owner@example.com").orElseThrow());
        grantee = new AccountPrincipal(users.findByEmail("perm-grantee@example.com").orElseThrow());
        outsider = new AccountPrincipal(users.findByEmail("perm-outsider@example.com").orElseThrow());
    }

    @AfterEach
    void cleanup() {
        permissions.deleteAllInBatch();
        files.deleteAllInBatch();
        users.deleteAll();
    }

    private long uploadOwnedFile(byte[] payload) throws Exception {
        var part = new MockMultipartFile("file", "handout.txt", "text/plain", payload);
        var res = mvc.perform(multipart("/api/files").file(part).with(user(owner)).with(csrf()))
                .andExpect(status().isCreated())
                .andReturn();
        return mapper.readTree(res.getResponse().getContentAsString()).get("id").asLong();
    }

    @Test
    void ownerGrantsListsRevokesAndGranteeDownloadsReadOnly() throws Exception {
        byte[] payload = "shared-read-only".getBytes(StandardCharsets.UTF_8);
        long fileId = uploadOwnedFile(payload);

        mvc.perform(post("/api/files/" + fileId + "/permissions").with(user(owner)).with(csrf())
                        .contentType("application/json")
                        .content(mapper.writeValueAsString(Map.of("email", "PERM-GRANTEE@example.com"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.granteeEmail").value("perm-grantee@example.com"))
                .andExpect(jsonPath("$.permission").value("READ"));

        mvc.perform(get("/api/files/" + fileId + "/permissions").with(user(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].granteeId").value(grantee.getAccountId()));

        mvc.perform(get("/api/shared-files").with(user(grantee)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].id").value(fileId))
                .andExpect(jsonPath("$.content[0].ownerEmail").value("perm-owner@example.com"));

        var pendingDownload = mvc.perform(get("/api/shared-files/" + fileId + "/download").with(user(grantee)))
                .andExpect(request().asyncStarted()).andReturn();
        mvc.perform(asyncDispatch(pendingDownload))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, org.hamcrest.Matchers.containsString("attachment")))
                .andExpect(content().bytes(payload));

        mvc.perform(get("/api/shared-files").with(user(outsider)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(0));
    }

    @Test
    void granteeCannotMutateReshareOrAccessAfterRevoke() throws Exception {
        long fileId = uploadOwnedFile("secret".getBytes(StandardCharsets.UTF_8));
        mvc.perform(post("/api/files/" + fileId + "/permissions").with(user(owner)).with(csrf())
                        .contentType("application/json").content("{\"email\":\"perm-grantee@example.com\"}"))
                .andExpect(status().isCreated());

        mvc.perform(patch("/api/files/" + fileId).with(user(grantee)).with(csrf())
                        .contentType("application/json").content("{\"originalName\":\"hacked.txt\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(delete("/api/files/" + fileId).with(user(grantee)).with(csrf()))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/files/" + fileId + "/permissions").with(user(grantee)).with(csrf())
                        .contentType("application/json").content("{\"email\":\"perm-outsider@example.com\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/files/" + fileId + "/permissions").with(user(grantee)))
                .andExpect(status().isNotFound());

        mvc.perform(delete("/api/files/" + fileId + "/permissions/" + grantee.getAccountId())
                        .with(user(owner)).with(csrf()))
                .andExpect(status().isNoContent());

        mvc.perform(get("/api/shared-files/" + fileId + "/download").with(user(grantee)))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/shared-files").with(user(grantee)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(0));
    }
}
