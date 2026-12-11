const SAMPLE_FLAG = "rag-store-sample";
const SAMPLE_USER = "rag-store-sample-user";

const NOTE_ID = "sample-cluster-notes";
const GLOBAL_ID = "sample-global";
const LOCAL_ID = "sample-local";
const NOTE_TEXT =
  "Cilium multicast uses BPF maps for group membership.\nThe interface control document defines field MSG_ID.\n";

type SampleDoc = {
  id: string;
  collection_id: string;
  scope: "global" | "local";
  filename: string;
  relative_path: string;
  text: string;
};

const extraDocs: SampleDoc[] = [];

export function sampleMode(): boolean {
  return sessionStorage.getItem(SAMPLE_FLAG) === "1";
}

export function enableSample(username: string): void {
  sessionStorage.setItem(SAMPLE_FLAG, "1");
  sessionStorage.setItem(SAMPLE_USER, username.trim() || "admin");
}

export function disableSample(): void {
  sessionStorage.removeItem(SAMPLE_FLAG);
  sessionStorage.removeItem(SAMPLE_USER);
}

export function looksLikeHtml(body: string): boolean {
  const start = body.trimStart().slice(0, 20).toLowerCase();
  return start.startsWith("<!doctype") || start.startsWith("<html");
}

function username(): string {
  return sessionStorage.getItem(SAMPLE_USER) || "admin";
}

function documents(): SampleDoc[] {
  return [
    {
      id: NOTE_ID,
      collection_id: GLOBAL_ID,
      scope: "global",
      filename: "cluster-notes.txt",
      relative_path: "cluster-notes.txt",
      text: NOTE_TEXT,
    },
    ...extraDocs,
  ];
}

function collectionName(id: string): string {
  if (id === GLOBAL_ID) return "general";
  if (id === LOCAL_ID) return "documents";
  return "collection";
}

export function sampleResponse(path: string, init: RequestInit = {}): unknown {
  const url = new URL(path, "http://rag-store.local");
  const method = (init.method || "GET").toUpperCase();
  const body = typeof init.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};

  if (url.pathname === "/api/v1/auth/login") {
    const parsed = body.username ? String(body.username) : username();
    enableSample(parsed);
    return { access_token: "sample-session", token_type: "bearer", expires_in: 900 };
  }
  if (url.pathname === "/api/v1/users/me") {
    const name = username();
    return {
      id: "sample-user",
      username: name,
      role: name === "admin" ? "admin" : "user",
      quota: { used_bytes: 0, max_bytes: 10737418240 },
    };
  }
  if (url.pathname === "/api/v1/collections" && method === "GET") {
    return {
      collections: [
        { id: GLOBAL_ID, name: "general", scope: "global", description: "Sample global collection", is_default: true },
        { id: LOCAL_ID, name: "documents", scope: "local", description: "Sample local collection", is_default: true },
      ],
    };
  }
  if (url.pathname === "/api/v1/collections" && method === "POST") {
    return { id: `sample-${Date.now()}`, name: String(body.name || "collection"), scope: body.scope, description: body.description, is_default: false };
  }
  const listing = url.pathname.match(/^\/api\/v1\/collections\/([^/]+)\/listing$/);
  if (listing) {
    const collectionId = decodeURIComponent(listing[1]);
    return {
      path: url.searchParams.get("path") || "",
      folders: [],
      documents: documents()
        .filter((doc) => doc.collection_id === collectionId)
        .map((doc) => ({
          id: doc.id,
          filename: doc.filename,
          relative_path: doc.relative_path,
          lifecycle_state: "published",
          ingestion_state: "completed",
        })),
    };
  }
  if (url.pathname === "/api/v1/search" && method === "POST") {
    const query = String(body.query || "").toLowerCase();
    const terms = query.split(/\s+/).filter(Boolean);
    const hits = documents()
      .filter((doc) => {
        const haystack = `${doc.filename}\n${doc.text}`.toLowerCase();
        return terms.length === 0 || terms.every((term) => haystack.includes(term));
      })
      .map((doc) => ({
        chunk_id: `${doc.id}-chunk`,
        document_id: doc.id,
        filename: doc.filename,
        relative_path: doc.relative_path,
        scope: doc.scope,
        collection: collectionName(doc.collection_id),
        page_number: 1,
        content: doc.text.trim(),
        excerpt: doc.text.trim(),
        score: 1,
        source_reference: `/api/v1/documents/${doc.id}`,
      }));
    return {
      mode: body.mode || "hybrid",
      scope: body.scope || "all",
      degraded: false,
      degradation_reasons: [],
      rerank_applied: false,
      hits,
    };
  }
  if (url.pathname === "/api/v1/jobs") {
    return {
      jobs: documents().map((doc) => ({
        id: `${doc.id}-job`,
        document_id: doc.id,
        state: "completed",
        job_type: "chunk_embed",
        progress: { chunks_generated: 1, chunks_embedded: 1 },
        last_error: "",
        attempt_count: 1,
      })),
    };
  }
  const documentMatch = url.pathname.match(/^\/api\/v1\/documents\/([^/]+)$/);
  if (documentMatch && method === "GET") {
    const doc = documents().find((item) => item.id === decodeURIComponent(documentMatch[1]));
    if (!doc) throw new Error("That sample document is not in this browser.");
    return {
      id: doc.id,
      filename: doc.filename,
      file_type: "txt",
      scope: doc.scope,
      relative_path: doc.relative_path,
      lifecycle_state: "published",
      ingestion_state: "completed",
      progress: {},
      chunk_count: 1,
      version: { parser: "sample", checksum: "sample" },
      conversion: { status: "sample" },
    };
  }
  if (url.pathname === "/api/v1/admin/system-status") {
    return { mode: "sample", database: "not connected", note: "Sample data. The document service is not connected." };
  }
  if (url.pathname === "/api/v1/admin/users") {
    return { users: [{ id: "sample-user", username: username(), role: "admin", is_active: "true" }] };
  }
  if (url.pathname === "/api/v1/admin/audit") {
    return { events: [] };
  }
  if (url.pathname.endsWith("/tables")) return { tables: [] };
  if (url.pathname.endsWith("/folders") && method === "POST") return { id: `folder-${Date.now()}`, path: body.path };
  return {};
}

export function sampleText(id: string): string {
  return documents().find((doc) => doc.id === id)?.text || "";
}

export function sampleDownload(path: string): Response | null {
  const match = path.match(/\/api\/v1\/documents\/([^/]+)\//);
  if (!match) return null;
  const text = sampleText(decodeURIComponent(match[1]));
  return new Response(text, { status: 200, headers: { "content-type": "text/plain" } });
}
