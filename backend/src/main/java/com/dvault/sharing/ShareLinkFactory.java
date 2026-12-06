package com.dvault.sharing;

import com.dvault.vault.VaultFile;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class ShareLinkFactory {
    private final SecureRandom random = new SecureRandom();
    private final PasswordEncoder passwords;
    private final String codeKey;
    private final ShareCredentialCipher cipher;

    public ShareLinkFactory(PasswordEncoder passwords, String codeKey) {
        this(passwords, codeKey, new ShareCredentialCipher(codeKey));
    }

    @Autowired
    public ShareLinkFactory(
            PasswordEncoder passwords,
            @Value("${dvault.sharing.code-hmac-key:}") String codeKey,
            ShareCredentialCipher cipher) {
        this.passwords = passwords;
        this.codeKey = codeKey;
        this.cipher = cipher;
    }

    public record Generated(ShareLink link, String token, String code) {
        @Override public String toString() { return "GeneratedShare[redacted]"; }
    }

    public Generated create(Long owner, VaultFile file, ShareDtos.Input input) {
        var share = new ShareLink();
        share.ownerId = owner;
        share.file = file;
        String token = secret(32);
        String code = input.codeEnabled() ? secret(10).toUpperCase() : null;
        share.tokenHash = hash(token);
        share.codeHash = code == null ? null : codeDigest(code);
        share.encryptedToken = cipher.encrypt(token);
        share.encryptedCode = code == null ? null : cipher.encrypt(code);
        configure(share, input);
        return new Generated(share, token, code);
    }

    void configure(ShareLink share, ShareDtos.Input input) {
        if (input.policy() == ShareLink.Policy.PASSWORD) {
            if (input.password() != null && !input.password().isEmpty()) {
                if (input.password().length() < 12 || input.password().getBytes(StandardCharsets.UTF_8).length > 72)
                    throw new ShareException(400, "INVALID_PASSWORD", "Use a password of at least 12 characters and at most 72 UTF-8 bytes");
                share.passwordHash = passwords.encode(input.password());
            } else if (share.passwordHash == null) {
                throw new ShareException(400, "PASSWORD_REQUIRED", "A password is required");
            }
        } else {
            share.passwordHash = null;
        }
        share.policy = input.policy();
        share.expiresAt = input.expiresAt();
        share.maxDownloads = input.maxDownloads();
    }

    String secret(int bytes) {
        byte[] value = new byte[bytes];
        random.nextBytes(value);
        return HexFormat.of().formatHex(value);
    }

    static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    String codeDigest(String code) {
        if (codeKey.getBytes(StandardCharsets.UTF_8).length < 32) {
            throw new ShareException(503, "CODE_NOT_CONFIGURED", "Share codes are unavailable; create a token-only link");
        }
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(codeKey.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(code.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
