package com.dvault.admin;

import com.dvault.auth.*;
import com.dvault.security.AccountPrincipal;
import com.dvault.user.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest @AutoConfigureMockMvc
class AdminIntegrationTest {
    @org.junit.jupiter.api.io.TempDir static java.nio.file.Path storageDir;
    @org.springframework.test.context.DynamicPropertySource
    static void storage(org.springframework.test.context.DynamicPropertyRegistry registry) {
        registry.add("dvault.storage.local.root-dir", () -> storageDir.toString());
    }
    @Autowired MockMvc mvc; @Autowired RegistrationService registration;
    @Autowired UserAccountRepository users; @Autowired JdbcTemplate jdbc;
    AccountPrincipal admin, member;
    @BeforeEach void setup() {
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("admin@example.com", "long-test-password"));
        registration.register(new AuthRequests.Credentials("member@example.com", "long-test-password"));
        jdbc.update("insert into user_roles(user_id,role_id) select u.id,r.id from users u,roles r where u.email=? and r.name='ADMIN'", "admin@example.com");
        admin = new AccountPrincipal(users.findByEmail("admin@example.com").orElseThrow());
        member = new AccountPrincipal(users.findByEmail("member@example.com").orElseThrow());
    }
    @Test void onlyAdminCanListAndReadSummary() throws Exception {
        mvc.perform(get("/api/admin/users")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/users").with(user(member))).andExpect(status().isForbidden());
        mvc.perform(get("/api/admin/users").with(user(admin))).andExpect(status().isOk())
            .andExpect(jsonPath("$.totalElements").value(2)).andExpect(jsonPath("$.content[0].passwordHash").doesNotExist());
        mvc.perform(get("/api/admin/summary").with(user(admin))).andExpect(status().isOk())
            .andExpect(jsonPath("$.users").value(2)).andExpect(jsonPath("$.activeUsers").value(2));
    }
    @Test void suspensionDeniesExistingPrincipalAndReactivationRestoresAccess() throws Exception {
        mvc.perform(patch("/api/admin/users/"+member.getAccountId()+"/status").with(user(admin)).with(csrf()).contentType("application/json").content("{\"status\":\"SUSPENDED\"}")).andExpect(status().isNoContent());
        mvc.perform(get("/api/users/me").with(user(member))).andExpect(status().isUnauthorized());
        mvc.perform(patch("/api/admin/users/"+member.getAccountId()+"/status").with(user(admin)).with(csrf()).contentType("application/json").content("{\"status\":\"ACTIVE\"}")).andExpect(status().isNoContent());
        mvc.perform(get("/api/users/me").with(user(member))).andExpect(status().isOk());
    }
    @Test void requiresCsrfAndValidStatusAndDisallowsSelfSuspension() throws Exception {
        String path="/api/admin/users/"+admin.getAccountId()+"/status";
        mvc.perform(patch(path).with(user(admin)).contentType("application/json").content("{\"status\":\"SUSPENDED\"}")).andExpect(status().isForbidden());
        mvc.perform(patch(path).with(user(admin)).with(csrf()).contentType("application/json").content("{\"status\":null}")).andExpect(status().isBadRequest());
        mvc.perform(patch(path).with(user(admin)).with(csrf()).contentType("application/json").content("{\"status\":\"SUSPENDED\"}")).andExpect(status().isConflict());
        mvc.perform(get("/api/admin/users?size=101").with(user(admin))).andExpect(status().isBadRequest());
    }
    @Test void adminCannotReadAnotherUsersPrivateFile() throws Exception {
        var result=mvc.perform(multipart("/api/files").file(new org.springframework.mock.web.MockMultipartFile("file","test.txt","text/plain",new byte[]{1,2,3})).with(user(member)).with(csrf())).andExpect(status().isCreated()).andReturn();
        long id=new com.fasterxml.jackson.databind.ObjectMapper().readTree(result.getResponse().getContentAsString()).get("id").asLong();
        mvc.perform(get("/api/files/"+id+"/download").with(user(admin))).andExpect(status().isNotFound());
    }
}
