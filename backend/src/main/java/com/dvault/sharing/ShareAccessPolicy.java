package com.dvault.sharing;

import org.springframework.security.crypto.password.PasswordEncoder;

// Internal context: A4 must derive authenticated/grant state server-side, never from a request boolean.
public interface ShareAccessPolicy {
    record Context(Long userId, boolean readGrant, String password) {
        @Override public String toString() { return "ShareAccessContext[redacted]"; }
    }
    boolean allows(ShareLink share, Context context);
    static ShareAccessPolicy forPolicy(ShareLink.Policy policy,PasswordEncoder passwords) {
        return switch(policy) {
            case PUBLIC -> new PublicAccess();
            case PASSWORD -> new PasswordAccess(passwords);
            case RESTRICTED -> new RestrictedAccess();
        };
    }
}
final class PublicAccess implements ShareAccessPolicy {
    public boolean allows(ShareLink share,Context context) { return true; }
}
record PasswordAccess(PasswordEncoder encoder) implements ShareAccessPolicy {
    public boolean allows(ShareLink share,Context context) { return context!=null && context.password()!=null && context.password().getBytes(java.nio.charset.StandardCharsets.UTF_8).length<=72 && share.passwordHash!=null && encoder.matches(context.password(),share.passwordHash); }
}
final class RestrictedAccess implements ShareAccessPolicy {
    public boolean allows(ShareLink share,Context context) { return context!=null && context.userId()!=null && context.readGrant(); }
}
