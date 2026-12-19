<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import {
  RinButton,
  RinCheckbox,
  RinColumn,
  RinDialog,
  RinGrid,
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
    <form @submit.prevent="emit('submit')">
      <RinColumn :gap="4">
        <RinInput
          id="shortlink-target-url"
          v-model="props.form.targetUrl"
          type="url"
          :label="t('shortlinks.targetUrlLabel')"
          :placeholder="t('shortlinks.targetUrlPlaceholder')"
          required
        />

        <RinGrid :cols="2" :gap="4">
          <RinColumn :gap="1">
            <RinInput
              id="shortlink-code"
              v-model="props.form.code"
              :label="t('shortlinks.codeLabel')"
              :placeholder="t('shortlinks.codePlaceholder')"
            />
            <span class="rin-text shortlink-hint" data-size="xs" data-tone="muted">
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
        </RinGrid>

        <RinGrid :cols="2" :gap="4">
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
        </RinGrid>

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

        <RinRow :gap="2" justify="end">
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
