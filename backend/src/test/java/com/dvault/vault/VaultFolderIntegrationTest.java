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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class VaultFolderIntegrationTest {
    @TempDir static Path storageDir;

    @DynamicPropertySource
    static void storageProps(DynamicPropertyRegistry registry) {
        registry.add("dvault.storage.mode", () -> "local");
        registry.add("dvault.storage.local.root-dir", () -> storageDir.toAbsolutePath().toString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired VaultFileRepository files;
    @Autowired VaultFolderRepository folders;
    @Autowired UserAccountRepository users;
    @Autowired RegistrationService registration;

    AccountPrincipal owner;
    AccountPrincipal other;

    @BeforeEach
    void setupAccounts() {
        files.deleteAll();
        folders.deleteAllInBatch();
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("folder-owner@example.com", "test-only-password"));
        registration.register(new AuthRequests.Credentials("folder-other@example.com", "test-only-password"));
        owner = new AccountPrincipal(users.findByEmail("folder-owner@example.com").orElseThrow());
        other = new AccountPrincipal(users.findByEmail("folder-other@example.com").orElseThrow());
    }

    @org.junit.jupiter.api.AfterEach
    void cleanup() {
        files.deleteAll();
        folders.deleteAllInBatch();
        users.deleteAll();
    }

    private long createFolder(AccountPrincipal principal, String name, Long parentId) throws Exception {
        var body = parentId == null
                ? Map.of("name", name, "moveToRoot", false)
                : Map.of("name", name, "parentId", parentId, "moveToRoot", false);
        var res = mvc.perform(post("/api/folders").with(user(principal)).with(csrf())
                        .contentType("application/json").content(mapper.writeValueAsString(body)))
                .andExpect(status().isCreated())
                .andReturn();
        return mapper.readTree(res.getResponse().getContentAsString()).get("id").asLong();
    }

    @Test
    void ownerManagesNestedFoldersBreadcrumbsFilesAndDeletion() throws Exception {
        long rootId = createFolder(owner, "Docs", null);
        long childId = createFolder(owner, "2026", rootId);

        mvc.perform(get("/api/folders").param("parentId", String.valueOf(childId)).with(user(owner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.breadcrumbs[0].name").value("Docs"))
                .andExpect(jsonPath("$.breadcrumbs[1].name").value("2026"));

        var filePart = new MockMultipartFile("file", "spec.txt", "text/plain", "spec".getBytes(StandardCharsets.UTF_8));
        var uploaded = mvc.perform(multipart("/api/files").file(filePart).param("folderId", String.valueOf(childId))
                        .with(user(owner)).with(csrf()))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.folderId").value(childId))
                .andReturn();
        long fileId = mapper.readTree(uploaded.getResponse().getContentAsString()).get("id").asLong();

        mvc.perform(delete("/api/folders/" + childId).with(user(owner)).with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("FOLDER_NOT_EMPTY"));

        mvc.perform(delete("/api/files/" + fileId).with(user(owner)).with(csrf())).andExpect(status().isNoContent());
        mvc.perform(delete("/api/folders/" + childId).with(user(owner)).with(csrf())).andExpect(status().isNoContent());
        mvc.perform(delete("/api/folders/" + rootId).with(user(owner)).with(csrf())).andExpect(status().isNoContent());
    }

    @Test
    void enforcesCrossOwnerIsolationAndCyclePrevention() throws Exception {
        long rootId = createFolder(owner, "Private", null);
        long childId = createFolder(owner, "Nested", rootId);

        mvc.perform(get("/api/folders/" + rootId).with(user(other))).andExpect(status().isNotFound());
        mvc.perform(patch("/api/folders/" + rootId).with(user(other)).with(csrf())
                        .contentType("application/json").content("{\"name\":\"Hacked\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(delete("/api/folders/" + rootId).with(user(other)).with(csrf())).andExpect(status().isNotFound());

        var crossFile = new MockMultipartFile("file", "x.txt", "text/plain", "x".getBytes(StandardCharsets.UTF_8));
        mvc.perform(multipart("/api/files").file(crossFile).param("folderId", String.valueOf(rootId))
                        .with(user(other)).with(csrf()))
                .andExpect(status().isNotFound());

        mvc.perform(patch("/api/folders/" + rootId).with(user(owner)).with(csrf())
                        .contentType("application/json")
                        .content(mapper.writeValueAsString(Map.of("parentId", childId, "moveToRoot", false))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("FOLDER_CYCLE"));
    }
}
