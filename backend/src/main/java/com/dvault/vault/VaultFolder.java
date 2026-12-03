package com.dvault.vault;

import com.dvault.user.UserAccount;
import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "folders")
public class VaultFolder {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "owner_id", nullable = false, updatable = false)
    private UserAccount owner;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "parent_id")
    private VaultFolder parent;

    @Column(nullable = false, length = 120)
    private String name;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected VaultFolder() {}

    public VaultFolder(UserAccount owner, VaultFolder parent, String name) {
        this.owner = owner;
        this.parent = parent;
        this.name = name;
        this.createdAt = Instant.now();
    }

    public Long getId() { return id; }
    public VaultFolder getParent() { return parent; }
    public Long getParentId() { return parent == null ? null : parent.getId(); }
    public String getName() { return name; }
    public Instant getCreatedAt() { return createdAt; }

    public void rename(String name) { this.name = name; }
    public void moveTo(VaultFolder parent) { this.parent = parent; }
}
