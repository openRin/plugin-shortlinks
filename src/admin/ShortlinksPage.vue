<script setup lang="ts">
import { AdminListState, AdminPagination } from "@openrin/admin-ui";
import {
  RinBadge,
  RinButton,
  RinCard,
  RinColumn,
  RinInput,
  RinRow,
  RinSelect,
  type RinSelectOption,
} from "@openrin/ui";
import {
  Copy,
  ExternalLink,
  MousePointerClick,
  Pencil,
  Plus,
  Trash2,
} from "lucide-vue-next";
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
      layout="column"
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

      <RinCard padding="none" class="shortlinks-list-card">
        <div
          v-for="item in items"
          :key="item.id"
          class="shortlink-row"
        >
          <RinColumn :gap="1" class="shortlink-primary">
            <RinRow :gap="2" align="center" wrap class="shortlink-heading">
              <code class="shortlink-code">/go/{{ item.code }}</code>
              <span v-if="item.title" class="rin-text shortlink-title" data-size="sm" data-weight="medium">
                {{ item.title }}
              </span>
              <RinBadge :tone="getStatusMeta(item).tone">
                {{ getStatusMeta(item).label }}
              </RinBadge>
              <RinBadge tone="muted">{{ item.statusCode }}</RinBadge>
            </RinRow>

            <a
              :href="item.targetUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="shortlink-target"
              :title="item.targetUrl"
            >
              <span>{{ item.targetUrl }}</span>
              <ExternalLink :size="12" />
            </a>

            <RinRow :gap="3" align="center" wrap class="shortlink-meta">
              <span class="shortlink-clicks">
                <MousePointerClick :size="12" />
                <span>{{ t("shortlinks.clicksLabel", { count: item.clicks }) }}</span>
              </span>
              <span v-if="item.expiresAt" class="rin-text" data-size="xs" data-tone="muted">
                {{ t("shortlinks.expiresAtLabel", { time: formatShortlinkTimestamp(item.expiresAt) }) }}
              </span>
              <span v-if="item.lastClickedAt" class="rin-text" data-size="xs" data-tone="muted">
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
      </RinCard>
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
