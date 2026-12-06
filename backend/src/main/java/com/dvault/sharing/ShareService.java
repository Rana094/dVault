package com.dvault.sharing;

import com.dvault.vault.VaultFileRepository;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ShareService {
    private final ShareLinkRepository shares; private final VaultFileRepository files; private final ShareLinkFactory factory;
    public ShareService(ShareLinkRepository shares,VaultFileRepository files,ShareLinkFactory factory) { this.shares=shares; this.files=files; this.factory=factory; }
    public record SharePage(List<ShareDtos.View> content,int page,int size,long totalElements,int totalPages) {}
    @Transactional public ShareDtos.Created create(Long owner,ShareDtos.Input input) {
        if(input.revoked()) throw new ShareException(400,"INVALID_SHARE","New shares cannot start revoked");
        var file=files.findByIdAndOwnerId(input.fileId(),owner).orElseThrow(this::missing);
        var generated=factory.create(owner,file,input);
        shares.saveAndFlush(generated.link());
        return new ShareDtos.Created(ShareDtos.View.from(generated.link()),generated.token(),generated.code());
    }
    @Transactional(readOnly=true) public SharePage list(Long owner,int page,int size) {
        if(page<0 || size<1 || size>100) throw new ShareException(400,"INVALID_PAGE","Use a nonnegative page and size 1–100");
        var result=shares.findByOwnerId(owner,PageRequest.of(page,size,Sort.by("id").descending())).map(ShareDtos.View::from);
        return new SharePage(result.getContent(),page,size,result.getTotalElements(),result.getTotalPages());
    }
    @Transactional(readOnly=true) public ShareDtos.View get(Long owner,Long id) { return ShareDtos.View.from(owned(owner,id)); }
    @Transactional public ShareDtos.View update(Long owner,Long id,ShareDtos.Input input) {
        var share=shares.lockOwned(id,owner).orElseThrow(this::missing);
        if(!share.file.getId().equals(input.fileId())) throw new ShareException(400,"FILE_IMMUTABLE","Create a new share to change its file");
        if(input.codeEnabled() != (share.codeHash!=null)) throw new ShareException(400,"CODE_IMMUTABLE","Code generation is a creation-only setting");
        factory.configure(share,input);
        if(input.revoked() && share.revokedAt==null) share.revokedAt=Instant.now();
        return ShareDtos.View.from(share);
    }
    @Transactional public ShareDtos.View revoke(Long owner,Long id) {
        var share=shares.lockOwned(id,owner).orElseThrow(this::missing);
        if(share.revokedAt==null) share.revokedAt=Instant.now();
        return ShareDtos.View.from(share);
    }
    @Transactional public void delete(Long owner,Long id) { shares.delete(shares.lockOwned(id,owner).orElseThrow(this::missing)); }
    private ShareLink owned(Long owner,Long id) { return shares.findByIdAndOwnerId(id,owner).orElseThrow(this::missing); }
    private ShareException missing() { return new ShareException(404,"SHARE_NOT_FOUND","Share or file not found"); }
}
