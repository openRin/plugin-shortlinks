<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import {
  RinButton,
  RinCheckbox,
  RinColumn,
  RinDialog,
  RinInput,
  RinRow,
  RinSelect,
  type RinSelectOption,
  RinTextarea,
} from "@openrin/ui";
import { computed } from "vue";
import { getShortlinkOrigin, type ShortlinkFormState } from "./use-shortlinks.ts";

const open = defineModel<boolean>("open", { default: false });

const props = defineProps<{
  editingId: number | null;
  saving: boolean;
  form: ShortlinkFormState;
}>();

const emit = defineEmits<{
  submit: [];
}>();

const { t } = useAdminI18n();

const statusCodeOptions = computed<RinSelectOption[]>(() => [
  { value: "302", label: t("shortlinks.statusCode302") },
  { value: "301", label: t("shortlinks.statusCode301") },
]);

const previewUrl = computed(() => {
  const code = props.form.code.trim();
  if (!code) return "";
  const origin = getShortlinkOrigin();
  return origin ? `${origin}/go/${code}` : `/go/${code}`;
});
</script>

<template>
  <RinDialog
    v-model:open="open"
    :title="props.editingId !== null ? t('shortlinks.editTitle') : t('shortlinks.createTitle')"
    size="md"
  >
    <form class="shortlink-form" @submit.prevent="emit('submit')">
      <RinColumn :gap="4">
        <RinInput
          id="shortlink-target-url"
          v-model="props.form.targetUrl"
          type="url"
          :label="t('shortlinks.targetUrlLabel')"
          :placeholder="t('shortlinks.targetUrlPlaceholder')"
          required
        />

        <div class="shortlink-form-grid">
          <RinColumn :gap="1">
            <RinInput
              id="shortlink-code"
              v-model="props.form.code"
              :label="t('shortlinks.codeLabel')"
              :placeholder="t('shortlinks.codePlaceholder')"
            />
            <span
              class="shortlink-hint"
              :class="{ 'shortlink-hint-preview': Boolean(previewUrl) }"
            >
              {{ previewUrl || t("shortlinks.codeHint") }}
            </span>
          </RinColumn>

          <RinSelect
            id="shortlink-status-code"
            :model-value="String(props.form.statusCode)"
            :label="t('shortlinks.statusCodeLabel')"
            :options="statusCodeOptions"
            @update:model-value="props.form.statusCode = Number($event) === 301 ? 301 : 302"
          />
        </div>

        <div class="shortlink-form-grid">
          <RinInput
            id="shortlink-title"
            v-model="props.form.title"
            :label="t('shortlinks.titleLabel')"
            :placeholder="t('shortlinks.titlePlaceholder')"
          />

          <RinInput
            id="shortlink-expires-at"
            v-model="props.form.expiresAt"
            type="datetime-local"
            :label="t('shortlinks.expiresInputLabel')"
          />
        </div>

        <RinTextarea
          id="shortlink-description"
          v-model="props.form.description"
          :label="t('shortlinks.descriptionLabel')"
          :placeholder="t('shortlinks.descriptionPlaceholder')"
          :rows="2"
        />

        <RinCheckbox
          id="shortlink-enabled"
          v-model="props.form.enabled"
          :label="t('shortlinks.enabledLabel')"
        />

        <RinRow :gap="2" justify="end" class="shortlink-dialog-actions">
          <RinButton
            type="button"
            variant="secondary"
            size="sm"
            :disabled="props.saving"
            @click="open = false"
          >
            {{ t("shortlinks.cancel") }}
          </RinButton>
          <RinButton
            type="submit"
            variant="primary"
            size="sm"
            :disabled="props.saving || !props.form.targetUrl.trim()"
          >
            {{ props.saving ? t("shortlinks.saving") : t("shortlinks.save") }}
          </RinButton>
        </RinRow>
      </RinColumn>
    </form>
  </RinDialog>
</template>

<style scoped lang="less">
.shortlink-form {
  width: 100%;
}

.shortlink-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--rin-space-4);
  align-items: start;
}

.shortlink-hint {
  font-size: 0.75rem;
  line-height: 1.45;
  color: var(--rin-text-muted);
  word-break: break-all;
}

.shortlink-hint-preview {
  font-family: var(--rin-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
}

.shortlink-dialog-actions {
  padding-top: var(--rin-space-3);
  border-top: 1px solid var(--rin-border);
}

@media (max-width: 640px) {
  .shortlink-form-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--rin-space-3);
  }
}
</style>
