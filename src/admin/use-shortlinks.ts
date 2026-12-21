import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { confirmDialog, copyToClipboard, toast } from "@openrin/ui";
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import {
  isSafeRedirectUrl,
  isShortlinkExpired,
  isValidShortlinkCode,
  normalizeExpiresAt,
  SHORTLINK_DEFAULT_PAGE_SIZE,
  type ShortlinkDTO,
  type ShortlinkStatusCode,
} from "../lib/types.ts";
import { shortlinksApi } from "./api.ts";

export type ShortlinkStatusFilter = "all" | "enabled" | "disabled";

export interface ShortlinkFormState {
  code: string;
  targetUrl: string;
  title: string;
  description: string;
  statusCode: ShortlinkStatusCode;
  expiresAt: string;
  enabled: boolean;
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatShortlinkTimestamp(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function getShortlinkOrigin(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return "";
}

export function useShortlinksPage() {
  const { t } = useAdminI18n();

  const items = ref<ShortlinkDTO[]>([]);
  const total = ref(0);
  const page = ref(1);
  const pageSize = SHORTLINK_DEFAULT_PAGE_SIZE;
  const searchQuery = ref("");
  const statusFilter = ref<ShortlinkStatusFilter>("all");
  const loading = ref(false);
  const hasLoaded = ref(false);
  const saving = ref(false);
  const dialogOpen = ref(false);
  const editingId = ref<number | null>(null);

  const form = reactive<ShortlinkFormState>({
    code: "",
    targetUrl: "",
    title: "",
    description: "",
    statusCode: 302,
    expiresAt: "",
    enabled: true,
  });

  const hasActiveFilter = computed(
    () => searchQuery.value.trim().length > 0 || statusFilter.value !== "all",
  );

  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let fetchSeq = 0;

  async function loadList() {
    const seq = ++fetchSeq;
    loading.value = true;
    try {
      const enabled =
        statusFilter.value === "enabled"
          ? true
          : statusFilter.value === "disabled"
            ? false
            : undefined;
      const res = await shortlinksApi.list({
        limit: pageSize,
        offset: (page.value - 1) * pageSize,
        q: searchQuery.value,
        enabled,
      });
      if (seq !== fetchSeq) return;
      items.value = res.items;
      total.value = res.total;
      hasLoaded.value = true;
    } catch (err) {
      if (seq !== fetchSeq) return;
      toastApiError(err, t("shortlinks.loadFailed"));
      hasLoaded.value = true;
    } finally {
      if (seq === fetchSeq) {
        loading.value = false;
      }
    }
  }

  function resetForm() {
    form.code = "";
    form.targetUrl = "";
    form.title = "";
    form.description = "";
    form.statusCode = 302;
    form.expiresAt = "";
    form.enabled = true;
  }

  function openCreateDialog() {
    editingId.value = null;
    resetForm();
    dialogOpen.value = true;
  }

  function openEditDialog(item: ShortlinkDTO) {
    editingId.value = item.id;
    form.code = item.code;
    form.targetUrl = item.targetUrl;
    form.title = item.title;
    form.description = item.description;
    form.statusCode = item.statusCode;
    form.expiresAt = toDatetimeLocalValue(item.expiresAt);
    form.enabled = item.enabled;
    dialogOpen.value = true;
  }

  async function saveShortlink() {
    const targetUrl = form.targetUrl.trim();
    if (!isSafeRedirectUrl(targetUrl)) {
      toast.error(t("shortlinks.invalidUrl"));
      return;
    }

    const code = form.code.trim();
    if (code && !isValidShortlinkCode(code)) {
      toast.error(t("shortlinks.invalidCode"));
      return;
    }

    const expires = normalizeExpiresAt(form.expiresAt);
    const expiresAt = expires.ok ? expires.value : null;

    saving.value = true;
    try {
      const payload = {
        code: code || undefined,
        targetUrl,
        title: form.title.trim(),
        description: form.description.trim(),
        statusCode: form.statusCode,
        enabled: form.enabled,
        expiresAt,
      };
      if (editingId.value !== null) {
        await shortlinksApi.update(editingId.value, payload);
        toast.success(t("shortlinks.updated"));
      } else {
        await shortlinksApi.create(payload);
        toast.success(t("shortlinks.created"));
        page.value = 1;
      }
      dialogOpen.value = false;
      await loadList();
    } catch (err) {
      toastApiError(err, t("shortlinks.loadFailed"));
    } finally {
      saving.value = false;
    }
  }

  async function confirmDelete(item: ShortlinkDTO) {
    const confirmed = await confirmDialog({
      title: t("shortlinks.deleteTitle"),
      description: t("shortlinks.deleteConfirm", { code: item.code }),
      confirmLabel: t("shortlinks.delete"),
      cancelLabel: t("shortlinks.cancel"),
      tone: "danger",
    });
    if (!confirmed) return;

    try {
      await shortlinksApi.remove(item.id);
      toast.success(t("shortlinks.deleted"));
      if (items.value.length === 1 && page.value > 1) {
        page.value -= 1;
      }
      await loadList();
    } catch (err) {
      toastApiError(err, t("shortlinks.loadFailed"));
    }
  }

  async function copyShortUrl(code: string) {
    const origin = getShortlinkOrigin();
    const fullUrl = origin ? `${origin}/go/${code}` : `/go/${code}`;
    await copyToClipboard(fullUrl, {
      onSuccess: () => {
        toast.success(t("shortlinks.copied"));
      },
    });
  }

  function handlePageChange(nextPage: number) {
    page.value = nextPage;
    void loadList();
  }

  function getStatusMeta(item: ShortlinkDTO): {
    tone: "success" | "warning" | "muted";
    label: string;
  } {
    if (!item.enabled) {
      return { tone: "muted", label: t("shortlinks.statusDisabled") };
    }
    if (isShortlinkExpired(item.expiresAt)) {
      return { tone: "warning", label: t("shortlinks.statusExpired") };
    }
    return { tone: "success", label: t("shortlinks.statusEnabled") };
  }

  watch(searchQuery, () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      page.value = 1;
      void loadList();
    }, 240);
  });

  watch(statusFilter, () => {
    page.value = 1;
    void loadList();
  });

  onMounted(() => {
    void loadList();
  });

  onUnmounted(() => {
    if (searchTimer) clearTimeout(searchTimer);
  });

  return {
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
  };
}
