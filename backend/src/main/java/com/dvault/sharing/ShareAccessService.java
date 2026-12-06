package com.dvault.sharing;

import java.time.Instant;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

@Service
public class ShareAccessService {
    private final PasswordEncoder passwords;
    public ShareAccessService(PasswordEncoder passwords) { this.passwords=passwords; }
    public void check(ShareLink share,ShareAccessPolicy.Context context) {
        if(share.expiresAt!=null && !share.expiresAt.isAfter(Instant.now()))
            throw new ShareException(410,"SHARE_EXPIRED","Share has expired");
        if(share.revokedAt!=null || (share.maxDownloads!=null && share.downloadCount>=share.maxDownloads))
            throw new ShareException(410,"SHARE_UNAVAILABLE","Share is revoked or its download limit is reached");
        if(!ShareAccessPolicy.forPolicy(share.policy,passwords).allows(share,context))
            throw new ShareException(403,"SHARE_DENIED","Share access denied");
    }
}
