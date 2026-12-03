package com.dvault.sharing;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import static org.junit.jupiter.api.Assertions.*;
class SharePolicyTest {
    final BCryptPasswordEncoder encoder=new BCryptPasswordEncoder(4);
    final ShareAccessService access=new ShareAccessService(encoder);
    ShareLink link(ShareLink.Policy policy) { var s=new ShareLink(); s.policy=policy; s.passwordHash=encoder.encode("long-test-password"); return s; }
    @Test void expiredSharesAreDeniedAcrossAllPolicies() {
        for(var policy:ShareLink.Policy.values()) {
            var share=link(policy); share.expiresAt=Instant.now().minusSeconds(1);
            assertThrows(ShareException.class,()->access.check(share,new ShareAccessPolicy.Context(1L,true,"long-test-password")));
        }
    }
    @Test void validPolicyContextsSucceed() {
        for(var policy:ShareLink.Policy.values()) assertDoesNotThrow(()->access.check(link(policy),new ShareAccessPolicy.Context(1L,true,"long-test-password")));
    }
    @Test void passwordAndRestrictedStrategiesDenyInvalidContexts() {
        assertThrows(ShareException.class,()->access.check(link(ShareLink.Policy.PASSWORD),new ShareAccessPolicy.Context(null,false,"wrong")));
        assertThrows(ShareException.class,()->access.check(link(ShareLink.Policy.RESTRICTED),new ShareAccessPolicy.Context(null,true,null)));
        assertThrows(ShareException.class,()->access.check(link(ShareLink.Policy.RESTRICTED),new ShareAccessPolicy.Context(1L,false,null)));
    }
    @Test void commonRevocationAndLimitChecksCannotBeBypassed() {
        for(var policy:ShareLink.Policy.values()) {
            var share=link(policy); share.revokedAt=Instant.now();
            assertThrows(ShareException.class,()->access.check(share,new ShareAccessPolicy.Context(1L,true,"long-test-password")));
            share.revokedAt=null; share.maxDownloads=1L; share.downloadCount=1;
            assertThrows(ShareException.class,()->access.check(share,new ShareAccessPolicy.Context(1L,true,"long-test-password")));
        }
    }
}
