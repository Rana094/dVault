package com.dvault.storage;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.AbortableInputStream;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;

@ExtendWith(MockitoExtension.class)
class S3StorageProviderTest {
    @Mock private S3Client s3Client;
    private S3StorageProvider provider;

    @BeforeEach
    void setUp() {
        provider = new S3StorageProvider(s3Client, "dvault-private-bucket", 512L);
    }

    @Test
    void streamsPrivateBucketUploadDownloadExistsAndDelete() throws IOException {
        byte[] payload = "s3-private-object".getBytes(StandardCharsets.UTF_8);
        String key = provider.generateObjectKey(12L);
        when(s3Client.putObject(any(PutObjectRequest.class), any(RequestBody.class))).thenAnswer(inv -> {
            RequestBody body = inv.getArgument(1);
            try (InputStream stream = body.contentStreamProvider().newStream()) {
                assertArrayEquals(payload, stream.readAllBytes());
            }
            return PutObjectResponse.builder().build();
        });

        StoredObject stored = provider.put(key, new ByteArrayInputStream(payload), payload.length, "");
        assertEquals(key, stored.objectKey());
        assertEquals(payload.length, stored.sizeBytes());

        ArgumentCaptor<PutObjectRequest> putCaptor = ArgumentCaptor.forClass(PutObjectRequest.class);
        verify(s3Client).putObject(putCaptor.capture(), any(RequestBody.class));
        assertEquals("dvault-private-bucket", putCaptor.getValue().bucket());
        assertEquals("application/octet-stream", putCaptor.getValue().contentType());
        assertNull(putCaptor.getValue().acl());

        var responseStream = new ResponseInputStream<>(
                GetObjectResponse.builder().build(),
                AbortableInputStream.create(new ByteArrayInputStream(payload)));
        when(s3Client.getObject(any(GetObjectRequest.class))).thenReturn(responseStream);
        try (InputStream downloaded = provider.get(key)) {
            assertArrayEquals(payload, downloaded.readAllBytes());
        }

        when(s3Client.headObject(any(HeadObjectRequest.class))).thenReturn(HeadObjectResponse.builder().build());
        assertTrue(provider.exists(key));
        provider.delete(key);
        verify(s3Client).deleteObject(DeleteObjectRequest.builder().bucket("dvault-private-bucket").key(key).build());
    }

    @Test
    void rejectsInvalidInputsCleansUpMismatchesAndMapsS3Errors() {
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(StorageException.class,
                () -> new S3StorageProvider(s3Client, "   ", 512L)).getStatus());

        byte[] data = "hello".getBytes(StandardCharsets.UTF_8);
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(StorageException.class,
                () -> provider.put("vault/../bad", new ByteArrayInputStream(data), data.length, "text/plain")).getStatus());
        assertEquals(HttpStatus.PAYLOAD_TOO_LARGE, assertThrows(StorageException.class,
                () -> provider.put("vault/1/big", new ByteArrayInputStream(new byte[513]), 513L, "text/plain")).getStatus());
        verifyNoInteractions(s3Client);

        when(s3Client.putObject(any(PutObjectRequest.class), any(RequestBody.class))).thenAnswer(inv -> {
            try (InputStream stream = inv.<RequestBody>getArgument(1).contentStreamProvider().newStream()) {
                stream.readAllBytes();
            }
            return PutObjectResponse.builder().build();
        });
        String key = provider.generateObjectKey(5L);
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(StorageException.class,
                () -> provider.put(key, new ByteArrayInputStream(data), 99L, "text/plain")).getStatus());
        verify(s3Client).deleteObject(DeleteObjectRequest.builder().bucket("dvault-private-bucket").key(key).build());

        when(s3Client.getObject(any(GetObjectRequest.class))).thenThrow(NoSuchKeyException.builder().message("missing").build());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(StorageException.class, () -> provider.get(key)).getStatus());

        when(s3Client.headObject(any(HeadObjectRequest.class))).thenThrow(S3Exception.builder().statusCode(404).message("missing").build());
        assertFalse(provider.exists(key));
    }
}
