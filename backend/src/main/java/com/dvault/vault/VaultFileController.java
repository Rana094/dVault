package com.dvault.vault;

import com.dvault.security.AccountPrincipal;
import com.dvault.vault.VaultDtos.FilePage;
import com.dvault.vault.VaultDtos.FileUpdateInput;
import com.dvault.vault.VaultDtos.FileView;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

@RestController
@RequestMapping("/api/files")
public class VaultFileController {
    private final VaultFileService service;

    public VaultFileController(VaultFileService service) {
        this.service = service;
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<FileView> upload(@AuthenticationPrincipal AccountPrincipal user,
                                           @RequestPart("file") MultipartFile file,
                                           @RequestParam(required = false) Long folderId) throws IOException {
        try (InputStream stream = file.getInputStream()) {
            FileView created = service.upload(user.getAccountId(), folderId,
                    file.getOriginalFilename(), file.getContentType(), file.getSize(), stream);
            return ResponseEntity.created(URI.create("/api/files/" + created.id())).body(created);
        }
    }

    @GetMapping
    public FilePage list(@AuthenticationPrincipal AccountPrincipal user,
                         @RequestParam(required = false) Long folderId,
                         @RequestParam(defaultValue = "false") boolean rootOnly,
                         @RequestParam(defaultValue = "0") int page,
                         @RequestParam(defaultValue = "10") int size) {
        return service.list(user.getAccountId(), folderId, rootOnly, page, size);
    }

    @GetMapping("/{id}")
    public FileView get(@AuthenticationPrincipal AccountPrincipal user, @PathVariable Long id) {
        return service.get(user.getAccountId(), id);
    }

    @GetMapping("/{id}/download")
    public ResponseEntity<StreamingResponseBody> download(@AuthenticationPrincipal AccountPrincipal user,
                                                          @PathVariable Long id) {
        return streamResponse(service.openDownload(user.getAccountId(), id));
    }

    static ResponseEntity<StreamingResponseBody> streamResponse(VaultFileService.DownloadStream download) {
        var meta = download.metadata();
        MediaType mediaType;
        try {
            mediaType = MediaType.parseMediaType(meta.contentType());
        } catch (org.springframework.http.InvalidMediaTypeException ex) {
            mediaType = MediaType.APPLICATION_OCTET_STREAM;
        }
        StreamingResponseBody body = output -> {
            try (InputStream in = download.stream()) {
                in.transferTo(output);
                output.flush();
            }
        };
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, FilenameSanitizer.attachmentHeader(meta.originalName()))
                .header("X-Content-Type-Options", "nosniff")
                .contentType(mediaType)
                .contentLength(meta.sizeBytes())
                .body(body);
    }

    @PatchMapping("/{id}")
    public FileView patch(@AuthenticationPrincipal AccountPrincipal user,
                          @PathVariable Long id,
                          @RequestBody FileUpdateInput input) {
        return service.update(user.getAccountId(), id, input);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AccountPrincipal user, @PathVariable Long id) {
        service.delete(user.getAccountId(), id);
    }
}
