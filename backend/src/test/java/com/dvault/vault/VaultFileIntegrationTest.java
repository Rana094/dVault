package com.dvault.vault;

import static org.junit.jupiter.api.Assertions.*;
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
class VaultFileIntegrationTest {
    @TempDir static Path storageDir;

    @DynamicPropertySource
    static void storageProps(DynamicPropertyRegistry registry) {
        registry.add("dvault.storage.mode", () -> "local");
        registry.add("dvault.storage.local.root-dir", () -> storageDir.toAbsolutePath().toString());
        registry.add("dvault.storage.max-file-size-bytes", () -> "1024");
        registry.add("dvault.storage.user-quota-bytes", () -> "1500");
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired VaultFileRepository files;
    @Autowired UserAccountRepository users;
    @Autowired RegistrationService registration;

    AccountPrincipal owner;
    AccountPrincipal other;

    @BeforeEach
    void setupAccounts() {
        files.deleteAll();
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("vault-owner@example.com", "test-only-password"));
        registration.register(new AuthRequests.Credentials("vault-other@example.com", "test-only-password"));
        owner = new AccountPrincipal(users.findByEmail("vault-owner@example.com").orElseThrow());
        other = new AccountPrincipal(users.findByEmail("vault-other@example.com").orElseThrow());
    }

    @Test
    void ownerCanUploadListDownloadRenameMoveAndDelete() throws Exception {
        byte[] content = "hello-vault-bytes".getBytes(StandardCharsets.UTF_8);
        var part = new MockMultipartFile("file", "../notes.txt", "text/plain", content);

        var createdResult = mvc.perform(multipart("/api/files").file(part).with(user(owner)).with(csrf()))
                .andExpect(status().isCreated())
                .andExpect(header().exists("Location"))
                .andExpect(jsonPath("$.originalName").value("notes.txt"))
                .andExpect(jsonPath("$.objectKey").doesNotExist())
                .andReturn();
        long id = mapper.readTree(createdResult.getResponse().getContentAsString()).get("id").asLong();

        mvc.perform(get("/api/files").with(user(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.usedBytes").value(content.length))
                .andExpect(jsonPath("$.quotaBytes").value(1500));

        var pendingDownload = mvc.perform(get("/api/files/" + id + "/download").with(user(owner)))
                .andExpect(request().asyncStarted()).andReturn();
        mvc.perform(asyncDispatch(pendingDownload))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, org.hamcrest.Matchers.containsString("attachment")))
                .andExpect(content().bytes(content));

        mvc.perform(patch("/api/files/" + id).with(user(owner)).with(csrf())
                        .contentType("application/json")
                        .content(mapper.writeValueAsString(Map.of("originalName", "renamed.txt", "clearFolder", true))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.originalName").value("renamed.txt"))
                .andExpect(jsonPath("$.folderId").doesNotExist());

        mvc.perform(delete("/api/files/" + id).with(user(owner)).with(csrf())).andExpect(status().isNoContent());
        mvc.perform(get("/api/files/" + id).with(user(owner))).andExpect(status().isNotFound());
    }

    @Test
    void enforcesOwnershipCsrfAndQuotaLimits() throws Exception {
        var part = new MockMultipartFile("file", "secret.txt", "text/plain", new byte[900]);
        var created = mvc.perform(multipart("/api/files").file(part).with(user(owner)).with(csrf()))
                .andExpect(status().isCreated()).andReturn();
        long id = mapper.readTree(created.getResponse().getContentAsString()).get("id").asLong();

        mvc.perform(get("/api/files/" + id)).andExpect(status().isUnauthorized());
        mvc.perform(multipart("/api/files").file(part).with(user(owner))).andExpect(status().isForbidden());

        mvc.perform(get("/api/files/" + id).with(user(other))).andExpect(status().isNotFound());
        mvc.perform(get("/api/files/" + id + "/download").with(user(other))).andExpect(status().isNotFound());
        mvc.perform(patch("/api/files/" + id).with(user(other)).with(csrf())
                        .contentType("application/json").content("{\"originalName\":\"stolen.txt\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(delete("/api/files/" + id).with(user(other)).with(csrf())).andExpect(status().isNotFound());

        var secondPart = new MockMultipartFile("file", "second.txt", "text/plain", new byte[700]);
        mvc.perform(multipart("/api/files").file(secondPart).with(user(owner)).with(csrf()))
                .andExpect(status().isPayloadTooLarge())
                .andExpect(jsonPath("$.code").value("QUOTA_EXCEEDED"));
    }
}
