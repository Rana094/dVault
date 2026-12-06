package com.dvault.sharing;
import com.dvault.vault.VaultFile;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class ShareFactoryTest {
    final BCryptPasswordEncoder encoder=new BCryptPasswordEncoder(4);
    final ShareLinkFactory factory=new ShareLinkFactory(encoder,"test-only-hmac-key-at-least-32-bytes");
    ShareDtos.Input input(ShareLink.Policy policy,String password,boolean code) { return new ShareDtos.Input(1L,policy,password,null,null,code,false); }
    @Test void generatesUniqueSecretsAndStoresEncryptedCredentialsAndDigests() {
        var cipher = new ShareCredentialCipher("test-only-hmac-key-at-least-32-bytes");
        var customFactory = new ShareLinkFactory(encoder, "test-only-hmac-key-at-least-32-bytes", cipher);
        var a=customFactory.create(1L,mock(VaultFile.class),input(ShareLink.Policy.PUBLIC,null,true));
        var b=customFactory.create(1L,mock(VaultFile.class),input(ShareLink.Policy.PUBLIC,null,true));
        assertNotEquals(a.token(),b.token()); assertNotEquals(a.code(),b.code());
        assertEquals(64,a.token().length()); assertEquals(20,a.code().length());
        assertEquals(ShareLinkFactory.hash(a.token()),a.link().tokenHash);
        assertEquals(customFactory.codeDigest(a.code()),a.link().codeHash);
        assertNotEquals(a.token(),a.link().encryptedToken);
        assertNotEquals(a.code(),a.link().encryptedCode);
        assertEquals(a.token(),cipher.decrypt(a.link().encryptedToken));
        assertEquals(a.code(),cipher.decrypt(a.link().encryptedCode));
        assertNull(cipher.decrypt("v1:invalid:tampered"));
        assertFalse(a.toString().contains(a.token()));
    }
    @Test void bcryptPasswordAndMissingConfiguration() {
        var a=factory.create(1L,mock(VaultFile.class),input(ShareLink.Policy.PASSWORD,"long-test-password",false));
        assertTrue(encoder.matches("long-test-password",a.link().passwordHash));
        assertThrows(ShareException.class,()->factory.create(1L,mock(VaultFile.class),input(ShareLink.Policy.PASSWORD,null,false)));
        assertThrows(ShareException.class,()->new ShareLinkFactory(encoder,"").create(1L,mock(VaultFile.class),input(ShareLink.Policy.PUBLIC,null,true)));
    }
}
