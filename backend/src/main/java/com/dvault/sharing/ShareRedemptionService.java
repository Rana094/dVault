package com.dvault.sharing;

import com.dvault.vault.FilePermissionService;
import java.time.Instant;
import java.util.Locale;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ShareRedemptionService {
    private final ShareLinkRepository shares;
    private final ShareLinkFactory factory;
    private final ShareAccessService access;
    private final FilePermissionService permissions;
    private final ApplicationEventPublisher events;
    public ShareRedemptionService(ShareLinkRepository shares,ShareLinkFactory factory,ShareAccessService access,FilePermissionService permissions,ApplicationEventPublisher events) {
        this.shares=shares; this.factory=factory; this.access=access; this.permissions=permissions; this.events=events;
    }
    public record Preview(String filename,long sizeBytes,ShareLink.Policy policy,Instant expiresAt) {}
    public record Download(String filename,long sizeBytes,String objectKey) {
        @Override public String toString() { return "ShareDownload[redacted]"; }
    }
    @Transactional(readOnly=true)
    public Preview redeem(RedemptionInput input,Long userId) {
        var share=find(input,false); authorize(share,input,userId);
        return new Preview(share.file.getOriginalName(),share.file.getSizeBytes(),share.policy,share.expiresAt);
    }
    @Transactional
    public Download reserve(RedemptionInput input,Long userId) {
        var share=find(input,true); authorize(share,input,userId);
        share.downloadCount++;
        events.publishEvent(new ShareDownloadEvent(UUID.randomUUID(),Instant.now(),share.ownerId,share.id,share.file.getId()));
        return new Download(share.file.getOriginalName(),share.file.getSizeBytes(),share.file.getObjectKey());
    }
    private void authorize(ShareLink share,RedemptionInput input,Long userId) {
        // Query actual server-side grants, never accept a client-supplied grant flag.
        boolean grant=share.policy==ShareLink.Policy.RESTRICTED && userId!=null && permissions.hasReadGrant(share.file.getId(),userId);
        access.check(share,new ShareAccessPolicy.Context(userId,grant,input.password()));
    }
    private ShareLink find(RedemptionInput input,boolean lock) {
        if(!input.isCredentialSelectionValid()) throw new ShareException(400,"INVALID_CREDENTIALS","Provide exactly one token or code");
        if(input.token()!=null && !input.token().isBlank()) {
            if(!input.token().matches("[a-f0-9]{64}")) throw missing();
            String hash=ShareLinkFactory.hash(input.token());
            return (lock?shares.lockByTokenHash(hash):shares.findByTokenHash(hash)).orElseThrow(this::missing);
        }
        String code=input.code().strip().toUpperCase(Locale.ROOT);
        if(!code.matches("[A-F0-9]{20}")) throw missing();
        String hash=factory.codeDigest(code);
        return (lock?shares.lockByCodeHash(hash):shares.findByCodeHash(hash)).orElseThrow(this::missing);
    }
    private ShareException missing() { return new ShareException(404,"SHARE_NOT_FOUND","Share not found"); }
}
