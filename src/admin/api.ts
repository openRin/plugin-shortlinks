import { apiRequest, mutateJson } from "@openrin/admin-runtime";
import type {
  ShortlinkDTO,
  ShortlinkInputPayload,
  ShortlinkListResponse,
  ShortlinkUpdatePayload,
} from "../lib/types.ts";

const BASE_PATH = "/api/v1/admin/shortlinks";

export interface ListShortlinksQuery {
  readonly limit: number;
  readonly offset: number;
  readonly q?: string;
  readonly enabled?: boolean;
}

export const shortlinksApi = {
  list(query: ListShortlinksQuery): Promise<ShortlinkListResponse> {
    const params = new URLSearchParams();
    params.set("limit", String(query.limit));
    params.set("offset", String(query.offset));
    if (query.q && query.q.trim().length > 0) {
      params.set("q", query.q.trim());
    }
    if (typeof query.enabled === "boolean") {
      params.set("enabled", query.enabled ? "true" : "false");
    }
    return apiRequest<ShortlinkListResponse>(`${BASE_PATH}?${params.toString()}`, {
      method: "GET",
    });
  },

  create(payload: ShortlinkInputPayload): Promise<ShortlinkDTO> {
    return mutateJson<ShortlinkDTO>("POST", BASE_PATH, payload);
  },

  update(id: number, payload: ShortlinkUpdatePayload): Promise<ShortlinkDTO> {
    return mutateJson<ShortlinkDTO>("PUT", `${BASE_PATH}/${id}`, payload);
  },

  remove(id: number): Promise<{ ok: boolean; id: number }> {
    return apiRequest<{ ok: boolean; id: number }>(`${BASE_PATH}/${id}`, {
      method: "DELETE",
    });
  },
};
