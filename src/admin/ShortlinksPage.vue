<script setup lang="ts">
import { AdminListState, AdminPagination } from "@openrin/admin-ui";
import {
  RinBadge,
  RinButton,
  RinColumn,
  RinInput,
  RinRow,
  RinSelect,
  type RinSelectOption,
} from "@openrin/ui";
import { Copy, ExternalLink, MousePointerClick, Pencil, Plus, Trash2 } from "lucide-vue-next";
import { computed } from "vue";
import ShortlinkDialog from "./ShortlinkDialog.vue";
import {
  formatShortlinkTimestamp,
  type ShortlinkStatusFilter,
  useShortlinksPage,
} from "./use-shortlinks.ts";

const {
  t,
  items,
  total,
  page,
  pageSize,
  searchQuery,
  statusFilter,
  loading,
  hasLoaded,
  saving,
  dialogOpen,
  editingId,
  form,
  hasActiveFilter,
  openCreateDialog,
  openEditDialog,
  saveShortlink,
  confirmDelete,
  copyShortUrl,
  handlePageChange,
  getStatusMeta,
} = useShortlinksPage();

const filterOptions = computed<RinSelectOption[]>(() => [
  { value: "all", label: t("shortlinks.filterAll") },
  { value: "enabled", label: t("shortlinks.filterEnabled") },
  { value: "disabled", label: t("shortlinks.filterDisabled") },
]);

const rows = computed(() =>
  items.value.map((item) => {
    const status = getStatusMeta(item);
    return {
      item,
      statusBadge: status.tone === "success" ? null : status,
    };
  }),
);
</script>

<template>
  <RinColumn :gap="4">
    <RinRow :gap="3" align="center" justify="between" wrap class="shortlinks-toolbar">
      <RinRow :gap="2" align="center" wrap class="shortlinks-filters">
        <div class="shortlinks-search">
          <RinInput
            id="shortlinks-search-input"
            v-model="searchQuery"
            type="search"
            size="sm"
            :placeholder="t('shortlinks.searchPlaceholder')"
            :aria-label="t('shortlinks.searchPlaceholder')"
          />
        </div>
        <div class="shortlinks-status-select">
          <RinSelect
            id="shortlinks-status-filter"
            :model-value="statusFilter"
            size="sm"
            :options="filterOptions"
            @update:model-value="statusFilter = ($event || 'all') as ShortlinkStatusFilter"
          />
        </div>
      </RinRow>

      <RinButton type="button" size="sm" @click="openCreateDialog">
        <Plus :size="14" />
        <span>{{ t("shortlinks.createButton") }}</span>
      </RinButton>
    </RinRow>

    <AdminListState
      layout="list-card"
      :loading="loading"
      :has-loaded="hasLoaded"
      :empty="items.length === 0"
      :empty-title="hasActiveFilter ? t('shortlinks.emptySearchTitle') : t('shortlinks.emptyTitle')"
      :empty-description="
        hasActiveFilter ? t('shortlinks.emptySearchDescription') : t('shortlinks.emptyDescription')
      "
    >
      <template #emptyAction>
        <RinButton v-if="!hasActiveFilter" type="button" size="sm" @click="openCreateDialog">
          <Plus :size="14" />
          <span>{{ t("shortlinks.createButton") }}</span>
        </RinButton>
      </template>

      <div
        v-for="{ item, statusBadge } in rows"
        :key="item.id"
        class="shortlink-row"
      >
        <RinColumn :gap="1" class="shortlink-primary">
          <RinRow :gap="2" align="center" wrap class="shortlink-heading">
            <code class="shortlink-code">/go/{{ item.code }}</code>
            <span v-if="item.title" class="shortlink-title" :title="item.title">
              {{ item.title }}
            </span>
            <RinBadge v-if="statusBadge" :tone="statusBadge.tone">
              {{ statusBadge.label }}
            </RinBadge>
          </RinRow>

          <a
            :href="item.targetUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="shortlink-target"
            :title="item.targetUrl"
          >
            <span>{{ item.targetUrl }}</span>
            <ExternalLink :size="12" class="shortlink-target-icon" />
          </a>

          <RinRow :gap="3" align="center" wrap class="shortlink-meta">
            <span class="shortlink-meta-item shortlink-http-status">
              HTTP {{ item.statusCode }}
            </span>
            <span class="shortlink-clicks">
              <MousePointerClick :size="12" />
              <span>{{ t("shortlinks.clicksLabel", { count: item.clicks }) }}</span>
            </span>
            <span v-if="item.expiresAt" class="shortlink-meta-item">
              {{ t("shortlinks.expiresAtLabel", { time: formatShortlinkTimestamp(item.expiresAt) }) }}
            </span>
            <span v-if="item.lastClickedAt" class="shortlink-meta-item">
              {{ t("shortlinks.lastClicked", { time: formatShortlinkTimestamp(item.lastClickedAt) }) }}
            </span>
          </RinRow>
        </RinColumn>

        <RinRow :gap="1" align="center" class="shortlink-actions">
          <RinButton
            type="button"
            variant="ghost"
            size="sm"
            :title="t('shortlinks.copyLink')"
            :aria-label="t('shortlinks.copyLink')"
            @click="copyShortUrl(item.code)"
          >
            <Copy :size="14" />
          </RinButton>
          <RinButton
            type="button"
            variant="ghost"
            size="sm"
            :title="t('shortlinks.edit')"
            :aria-label="t('shortlinks.edit')"
            @click="openEditDialog(item)"
          >
            <Pencil :size="14" />
          </RinButton>
          <RinButton
            type="button"
            variant="ghost"
            size="sm"
            :title="t('shortlinks.delete')"
            :aria-label="t('shortlinks.delete')"
            @click="confirmDelete(item)"
          >
            <Trash2 :size="14" />
          </RinButton>
        </RinRow>
      </div>
    </AdminListState>

    <AdminPagination
      :page="page"
      :page-size="pageSize"
      :total="total"
      :loading="loading"
      @change="handlePageChange"
    />

    <ShortlinkDialog
      v-model:open="dialogOpen"
      :editing-id="editingId"
      :saving="saving"
      :form="form"
      @submit="saveShortlink"
    />
  </RinColumn>
</template>

<style scoped lang="less">
.shortlinks-toolbar {
  width: 100%;
}

.shortlinks-filters {
  flex: 1 1 auto;
  min-width: 0;
}

.shortlinks-search {
  flex: 1 1 220px;
  max-width: 320px;
  min-width: 160px;
}

.shortlinks-status-select {
  width: 136px;
  flex-shrink: 0;
}

.shortlink-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--rin-space-4);
  padding: 0.9rem 1.15rem;
  transition: background-color var(--rin-motion-fast);

  &:hover {
    background: var(--rin-surface-muted);
  }
}

.shortlink-primary {
  min-width: 0;
  flex: 1 1 0%;
}

.shortlink-heading {
  min-width: 0;
}

.shortlink-code {
  display: inline-flex;
  align-items: center;
  padding: 0.125rem 0.5rem;
  border-radius: var(--rin-radius-sm);
  border: 1px solid var(--rin-border);
  background: var(--rin-surface-subtle);
  font-family: var(--rin-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.35;
  color: var(--rin-text);
  max-width: 100%;
  overflow-wrap: anywhere;
}

.shortlink-title {
  color: var(--rin-text);
  font-size: 0.875rem;
  font-weight: 500;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 280px;
}

.shortlink-target {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  max-width: 100%;
  font-size: 0.8125rem;
  color: var(--rin-text-muted);
  text-decoration: none;
  transition: color var(--rin-motion-fast);

  span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &:hover {
    color: var(--rin-text);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  &:focus-visible {
    outline: 2px solid var(--rin-accent);
    outline-offset: 2px;
    border-radius: var(--rin-radius-sm);
  }
}

.shortlink-target-icon {
  flex-shrink: 0;
}

.shortlink-meta {
  font-size: 0.75rem;
  color: var(--rin-text-muted);
}

.shortlink-meta-item {
  font-size: 0.75rem;
  color: var(--rin-text-muted);
}

.shortlink-http-status {
  font-variant-numeric: tabular-nums;
}

.shortlink-clicks {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  font-variant-numeric: tabular-nums;
  color: var(--rin-text-muted);
}

.shortlink-actions {
  flex-shrink: 0;
}

@media (max-width: 640px) {
  .shortlinks-search {
    max-width: none;
    flex-basis: 100%;
  }

  .shortlinks-status-select {
    flex: 1 1 auto;
    min-width: 120px;
  }

  .shortlink-row {
    align-items: flex-start;
    flex-direction: column;
    gap: 0.65rem;
    padding: 0.85rem 1rem;
  }

  .shortlink-primary {
    flex: 0 0 auto;
    width: 100%;
  }

  .shortlink-title {
    max-width: 100%;
  }

  .shortlink-actions {
    width: 100%;
    justify-content: flex-end;
  }
}

@media (prefers-reduced-motion: reduce) {
  .shortlink-row,
  .shortlink-target {
    transition: none;
  }
}
</style>
