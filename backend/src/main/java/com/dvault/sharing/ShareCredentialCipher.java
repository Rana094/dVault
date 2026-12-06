package com.dvault.sharing;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class ShareCredentialCipher {
    private static final String PREFIX = "v1:";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final SecureRandom random = new SecureRandom();
    private final SecretKeySpec keySpec;

    @Autowired
    public ShareCredentialCipher(
            @Value("${dvault.sharing.token-encryption-key:}") String dedicatedKey,
            @Value("${dvault.sharing.code-hmac-key:}") String hmacKey,
            @Value("${spring.datasource.password:dvault-local-fallback}") String fallbackKey) {
        String source = !dedicatedKey.isBlank()
                ? dedicatedKey
                : !hmacKey.isBlank()
                        ? hmacKey
                        : fallbackKey;
        this.keySpec = deriveKey(source);
    }

    public ShareCredentialCipher(String keyMaterial) {
        this.keySpec = deriveKey(keyMaterial == null || keyMaterial.isBlank() ? "dvault-unit-test-key" : keyMaterial);
    }

    private static SecretKeySpec deriveKey(String material) {
        try {
            MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
            byte[] key = sha256.digest(("dvault-share-credential-v1:" + material).getBytes(StandardCharsets.UTF_8));
            return new SecretKeySpec(key, "AES");
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Could not initialize share credential cipher", ex);
        }
    }

    public String encrypt(String plaintext) {
        if (plaintext == null || plaintext.isEmpty()) return null;
        try {
            byte[] iv = new byte[IV_BYTES];
            random.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, keySpec, new GCMParameterSpec(TAG_BITS, iv));
            byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            return PREFIX
                    + Base64.getEncoder().encodeToString(iv)
                    + ":"
                    + Base64.getEncoder().encodeToString(encrypted);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Could not encrypt share credential", ex);
        }
    }

    public String decrypt(String encoded) {
        if (encoded == null || !encoded.startsWith(PREFIX)) return null;
        String[] parts = encoded.substring(PREFIX.length()).split(":", 2);
        if (parts.length != 2) return null;
        try {
            byte[] iv = Base64.getDecoder().decode(parts[0]);
            byte[] ciphertext = Base64.getDecoder().decode(parts[1]);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, keySpec, new GCMParameterSpec(TAG_BITS, iv));
            return new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException | GeneralSecurityException ex) {
            return null;
        }
    }
}
