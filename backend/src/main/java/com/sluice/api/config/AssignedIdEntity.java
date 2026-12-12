package com.sluice.api.config;

import jakarta.persistence.MappedSuperclass;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Transient;
import java.util.UUID;
import org.springframework.data.domain.Persistable;

/**
 * Base for entities whose UUID is assigned in code. Without it Spring Data cannot tell a new instance from a
 * detached one, so {@code save} calls {@code merge} and issues a SELECT before every INSERT. The flag is not
 * persisted and adds no column; entities loaded from the database or already inserted are never "new".
 */
@MappedSuperclass
public abstract class AssignedIdEntity implements Persistable<UUID> {

    @Transient
    private boolean isNew = true;

    @Override
    public boolean isNew() {
        return isNew;
    }

    @PostLoad
    @PostPersist
    void markNotNew() {
        this.isNew = false;
    }
}
