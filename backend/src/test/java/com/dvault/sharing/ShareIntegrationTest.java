package com.dvault.sharing;

import com.dvault.auth.*;
import com.dvault.security.AccountPrincipal;
import com.dvault.user.UserAccountRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.MockMvc;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties="dvault.sharing.code-hmac-key=test-only-hmac-key-at-least-32-bytes") @AutoConfigureMockMvc
class ShareIntegrationTest {
    @TempDir static Path storageDir;
    @DynamicPropertySource static void storage(DynamicPropertyRegistry props) { props.add("dvault.storage.local.root-dir",()->storageDir.toString()); }
    @Autowired MockMvc mvc; @Autowired ObjectMapper mapper; @Autowired UserAccountRepository users;
    @Autowired RegistrationService registration; @Autowired ShareLinkRepository shares;
    AccountPrincipal owner,other; long fileId;
    @BeforeEach void setup() throws Exception {
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("share-owner@example.com","long-test-password"));
        registration.register(new AuthRequests.Credentials("share-other@example.com","long-test-password"));
        owner=new AccountPrincipal(users.findByEmail("share-owner@example.com").orElseThrow());
        other=new AccountPrincipal(users.findByEmail("share-other@example.com").orElseThrow());
        var result=mvc.perform(multipart("/api/files").file(new MockMultipartFile("file","share.txt","text/plain",new byte[]{1})).with(user(owner)).with(csrf())).andExpect(status().isCreated()).andReturn();
        fileId=mapper.readTree(result.getResponse().getContentAsString()).get("id").asLong();
    }
    String input(String policy) throws Exception { return mapper.writeValueAsString(Map.of("fileId",fileId,"policy",policy,"codeEnabled",true)); }
    long create() throws Exception {
        var result=mvc.perform(post("/api/shares").with(user(owner)).with(csrf()).contentType("application/json").content(input("PUBLIC")))
            .andExpect(status().isCreated()).andExpect(header().string("Cache-Control","no-store")).andReturn();
        var body=mapper.readTree(result.getResponse().getContentAsString());
        long id=body.get("share").get("id").asLong();
        var saved=shares.findById(id).orElseThrow();
        assertNotEquals(body.get("token").asText(),saved.tokenHash);
        assertNotEquals(body.get("code").asText(),saved.codeHash);
        return id;
    }
    @Test void ownerCrudNeverRevealsSecretsAgain() throws Exception {
        long id=create();
        mvc.perform(get("/api/shares/"+id).with(user(owner))).andExpect(status().isOk()).andExpect(jsonPath("$.token").doesNotExist()).andExpect(jsonPath("$.tokenHash").doesNotExist());
        mvc.perform(get("/api/shares").with(user(owner))).andExpect(jsonPath("$.totalElements").value(1));
        String update=mapper.writeValueAsString(Map.of("fileId",fileId,"policy","PUBLIC","revoked",true,"codeEnabled",true));
        mvc.perform(put("/api/shares/"+id).with(user(owner)).with(csrf()).contentType("application/json").content(update)).andExpect(status().isOk()).andExpect(jsonPath("$.revokedAt").isNotEmpty());
        mvc.perform(delete("/api/shares/"+id).with(user(owner)).with(csrf())).andExpect(status().isNoContent());
        mvc.perform(get("/api/shares/"+id).with(user(owner))).andExpect(status().isNotFound());
    }
    @Test void crossOwnerAccessAndSharingAreDenied() throws Exception {
        long id=create();
        mvc.perform(get("/api/shares/"+id).with(user(other))).andExpect(status().isNotFound());
        mvc.perform(get("/api/shares").with(user(other))).andExpect(jsonPath("$.totalElements").value(0));
        mvc.perform(post("/api/shares").with(user(other)).with(csrf()).contentType("application/json").content(input("PUBLIC"))).andExpect(status().isNotFound());
        mvc.perform(delete("/api/shares/"+id).with(user(other)).with(csrf())).andExpect(status().isNotFound());
    }
    @Test void validationSessionAndCsrfRequired() throws Exception {
        mvc.perform(get("/api/shares")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/shares").with(user(owner)).contentType("application/json").content(input("PUBLIC"))).andExpect(status().isForbidden());
        mvc.perform(post("/api/shares").with(user(owner)).with(csrf()).contentType("application/json").content(input("PASSWORD"))).andExpect(status().isBadRequest());
        mvc.perform(post("/api/shares").with(user(owner)).with(csrf()).contentType("application/json").content("{\"fileId\":0,\"policy\":\"PUBLIC\"}")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/shares?size=101").with(user(owner))).andExpect(status().isBadRequest());
    }
    @Test void deletingFileCascadesShareMetadata() throws Exception {
        long id=create();
        mvc.perform(delete("/api/files/"+fileId).with(user(owner)).with(csrf())).andExpect(status().isNoContent());
        assertTrue(shares.findById(id).isEmpty());
    }
}
