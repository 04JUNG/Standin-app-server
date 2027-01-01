/** Real Hono + SQL store + queue, with a controlled worker fixture (not Blender evidence). */
import {
  fixtureSelection,
  fixturePacket,
  fixtureReceipt,
  protocolFixture,
  fixtureBinaryState,
  fixtureBinaryReceipt,
  syntheticFbx,
} from "./fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ConverterError, sha256Hex } from "../converter/client.js";
import { PGlite } from "@electric-sql/pglite";
import { Hono } from "hono";
import type { AppEnv } from "../env.js";
import { INTERACTIVE_SCHEMA } from "./schema.js";
import { OperationStore, type Db, type Stage } from "./store.js";
import { InteractiveService } from "./service.js";
import { createInteractiveRoutes } from "./routes.js";
import {
  HTTP_SCHEMA,
  InteractiveError,
  hash,
  publicOperation,
  type Operation,
} from "./model.js";
import type { ResolvedSelection } from "./selection.js";
import type { SkinPreview } from "../appearance/skin-preview.js";
import { decodeTyped } from "./packet.js";
const owner = "inst_owner",
  job = "job_fixture";
async function setup() {
  const pg = new PGlite();
  await pg.exec(
    `CREATE TABLE installations(id TEXT PRIMARY KEY);CREATE TABLE jobs(id TEXT PRIMARY KEY,installation_id TEXT,status TEXT);INSERT INTO installations VALUES('inst_owner'),('inst_other');INSERT INTO jobs VALUES('job_fixture','inst_owner','completed');${INTERACTIVE_SCHEMA}`,
  );
  // PGlite serialises transactions and does not implement advisory locks; all other SQL is real.
  const adapt = (db: {
    query<T>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
  }): Db => ({
    query: async <T>(sql: string, args?: unknown[]) =>
      sql.includes("pg_advisory_xact_lock")
        ? { rows: [] }
        : db.query<T>(sql, args),
  });
  let now = Date.now();
  const store = new OperationStore(
    (fn) => pg.transaction((tx) => fn(adapt(tx))),
    () => now,
  );
  const state = {
    selection: "first",
    skinAvailable: false,
    skinChecks: 0,
    skinCheckError: undefined as unknown,
    scope: "full" as ResolvedSelection["scope"],
    skinAsset: "fixture asset manifest version 1",
    skinCalls: 0,
    skinAssetReads: 0,
    skinPreview: undefined as SkinPreview | undefined,
    onSkinAssetRead: undefined as (() => void) | undefined,
    corruptSkinFile: false,
    skinHold: undefined as Promise<void> | undefined,
    skinReceiptCorrupt: false,
    skinReceipts: new Map<string, Record<string, unknown>>(),
    outlineAvailable: false,
    outlineCalls: 0,
    corruptOutlineFile: false,
    outlineHold: undefined as Promise<void> | undefined,
    valid: true,
    resolveUnavailable: false,
    afterWorkValidationFailures: 0,
    runtimeFailures: 0,
    runtimeError: new InteractiveError("BODY_PREVIEW_UNAVAILABLE", 503) as Error,
    solveCalls: 0,
    exportCalls: 0,
    cancelCalls: 0,
    posterFail: false,
    auxiliary: 0,
    corruptFile: false,
    invalidReceipt: false,
    hold: undefined as Promise<void> | undefined,
    fileHold: undefined as Promise<void> | undefined,
    events: [] as string[],
    sent: [] as number[],
    // Binary state (standin-binary-f64le-v2) controls.
    binaryEnabled: true,
    converterBinary: true,
    corruptBinary: false,
    solveOptions: [] as unknown[],
    modelMedia: [] as Array<string | undefined>,
    variantsCalls: 0,
  };
  const resolver = async () => {
    if (state.runtimeFailures > 0) { state.runtimeFailures--; throw state.runtimeError; }
    if (state.resolveUnavailable) throw new Error("temporary upstream failure");
    if (!state.valid) throw new InteractiveError("NOT_FOUND", 404);
    return { ...fixtureSelection(hash(state.selection)), scope: state.scope };
  };
  const skinBytes = (op: Operation) => Buffer.concat([syntheticFbx, Buffer.from(`|skin:${op.skin?.id}`)]);
  const service = new InteractiveService({
    store,
    resolve: resolver,
    skin: {
      check: async () => { state.skinChecks++; if (state.skinCheckError) throw state.skinCheckError;
        if (!state.skinAvailable) throw new InteractiveError("SKIN_NOT_CSP_CERTIFIED", 503);
        return { identity: hash(state.skinAsset), supportedIds: ["default", "gray-guide", "flesh", "flesh-guide", "muscle"], preview: state.skinPreview }; },
      asset: async () => {
        state.skinAssetReads++;
        state.onSkinAssetRead?.();
        return { bytes: Buffer.from("preview"), contentType: "image/png" };
      },
      prepare: async (op, _selection, source, signal) => {
        state.skinCalls++;
        assert.deepEqual(source, syntheticFbx);
        await state.skinHold;
        if (signal.aborted) throw new Error("aborted");
        const receipt = { artifactSha256: sha256Hex(skinBytes(op)), artifactBytes: skinBytes(op).length,
          sourceArtifactSha256: sha256Hex(syntheticFbx) };
        state.skinReceipts.set(op.operationId, receipt);
        return state.skinReceiptCorrupt ? { ...receipt, sourceArtifactSha256: hash("wrong source") } : receipt;
      },
      file: async op => { await state.fileHold; return state.corruptSkinFile ? Buffer.from("corrupt skin") : skinBytes(op); },
    },
    // Controlled postprocess fixture only. Real Converter verification is tested separately.
    outline: {
      check: async () => { if (!state.outlineAvailable) throw new InteractiveError("OUTLINE_NOT_CSP_CERTIFIED", 503); },
      prepare: async (op, _selection, source, signal) => {
        state.outlineCalls++;
        assert.deepEqual(source, op.skin ? skinBytes(op) : syntheticFbx);
        if (op.skin) assert.equal(op.receipt!.artifactSha256, sha256Hex(skinBytes(op)));
        await state.outlineHold;
        if (signal.aborted) throw new Error("aborted");
        const base = op.skin ? skinBytes(op) : syntheticFbx;
        return { artifactSha256: sha256Hex(Buffer.concat([base, Buffer.from("!")])), artifactBytes: base.length + 1,
          sourceArtifactSha256: sha256Hex(base) };
      },
      file: async op => { await state.fileHold; return state.corruptOutlineFile ? Buffer.from("corrupt outlined bytes") : Buffer.concat([op.skin ? skinBytes(op) : syntheticFbx, Buffer.from("!")]); },
    },
    binaryState: () => state.binaryEnabled,
    worker: {
      solve: async (_s, op, signal, ...options) => {
        state.solveCalls++;
        state.sent.push(op.revision);
        state.solveOptions.push(...options);
        await state.hold;
        if (signal.aborted) throw new Error("aborted");
        state.runtimeFailures = state.afterWorkValidationFailures;
        const requested = options[0]?.stateEncoding;
        if (requested === "standin-binary-f64le-v2" && state.converterBinary)
          return { snapshotId: "snapshot", packet: fixtureBinaryState(op).packet, stateEncoding: requested };
        // A current Converter echoes v1 (kill switch); an older one would send no header.
        return { snapshotId: "snapshot", packet: fixturePacket(op), ...(requested ? { stateEncoding: "typed-f64be-json-v1" } : {}) };
      },
      model: async (op, _signal, mediaType) => {
        state.modelMedia.push(mediaType);
        if (mediaType !== "application/vnd.standin.solved-pose-state-v2")
          return Buffer.from(JSON.stringify(fixturePacket(op)));
        const bytes = Buffer.from(fixtureBinaryState(op).bytes);
        if (state.corruptBinary) bytes[bytes.length - 1] ^= 1;
        return bytes;
      },
      variants: async () => {
        state.variantsCalls++;
        return Buffer.from("{}");
      },
      export: async (op) => {
        state.exportCalls++;
        await state.hold;
        const receipt = op.stateEncoding === "standin-binary-f64le-v2" ? fixtureBinaryReceipt(op) : fixtureReceipt(op);
        state.runtimeFailures = state.afterWorkValidationFailures;
        return state.invalidReceipt ? { ...receipt, verified: false } : receipt;
      },
      file: async () => {
        await state.fileHold;
        return state.corruptFile
          ? Buffer.from("unverified bytes")
          : syntheticFbx;
      },
      cancel: async () => {
        state.cancelCalls++;
      },
    },
    posters: {
      publishAuxiliary: async () => {
        state.auxiliary++;
      },
      publish: async () => ({ sha256: hash("png"), renderer: "fixture" }),
      read: async () => Buffer.from("png"),
    },
    renderPoster: async () => {
      if (state.posterFail) throw new Error("capture");
      return Buffer.from("png");
    },
    metric: (e) => state.events.push(e),
  });
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    if (!c.req.raw.headers.has("X-Standin-Interactive-Protocol"))
      c.req.raw.headers.set("X-Standin-Interactive-Protocol", "pose-body-only-v1");
    c.set("installationId", c.req.header("X-Owner") ?? owner);
    c.set("requestId", "req_fixture");
    await next();
  });
  app.route(
    "/v1/analysis/jobs",
    createInteractiveRoutes(service, () => true),
  );
  const base = `/v1/analysis/jobs/${job}/people/0/interactive-state`;
  const request = (path = "", method = "GET", body?: unknown, as = owner, headers: Record<string, string> = {}) =>
    app.request(`${base}${path}`, {
      method,
      headers: { "X-Owner": as, "Content-Type": "application/json", ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const prepare = (
    revision = 1,
    expectedRevision = 0,
    mutationId = `mutation-${revision}`,
    extra = {},
    headers: Record<string, string> = {},
  ) =>
    request("", "POST", {
      schemaVersion: HTTP_SCHEMA,
      candidateId: "candidate",
      revision,
      expectedRevision,
      expectedStateHash: null,
      mutationId,
      ...extra,
    }, owner, headers);
  const read = (id: string) =>
    store.get({ installationId: owner, jobId: job, personIndex: 0 }, id);
  return {
    app,
    pg,
    store,
    state,
    service,
    prepare,
    request,
    read,
    advance: () => {
      now += 3600001;
    },
    tick: (s: Stage) => service.tick(s),
  };
}

for (const probe of ["runtime", "catalog"] as const) test(`post-solve and post-export ${probe} outages keep one operation and never repeat Converter work`, async () => {
  const s = await setup();
  try {
    if (probe === "catalog") s.state.runtimeError = new ConverterError("CONVERTER_UNAVAILABLE", "catalog temporarily unavailable");
    const op = await (await s.prepare()).json() as ReturnType<typeof publicOperation>;
    s.state.afterWorkValidationFailures = 1;
    await s.tick("preview");
    assert.equal((await s.read(op.operationId)).previewState, "authoritative");
    assert.equal((await s.request(`/${op.operationId}/model`)).status, 200);
    await s.request(`/${op.operationId}/export`, "POST");
    await s.tick("export");
    assert.equal((await s.read(op.operationId)).exportState, "ready");
    assert.equal(s.state.solveCalls, 1);
    assert.equal(s.state.exportCalls, 1);
    assert.equal(s.state.events.filter(e => e === "artifact_revalidation_retry").length, 2);
    assert.ok(!s.state.events.includes("artifact_prepare_failed"));
  } finally { await s.pg.close(); }
});
test("prepare is immediate; repeated mutation is idempotent; request does not accept client matrices", async () => {
  const s = await setup();
  try {
    const r = await s.prepare();
    assert.equal(r.status, 202);
    const o = await r
      .json()
      .then((v) => v as ReturnType<typeof publicOperation>);
    assert.equal(o.previewState, "solving");
    assert.equal(o.stateHash, null);
    assert.equal(s.state.solveCalls, 0);
    const replay = await s.prepare();
    assert.equal(replay.status, 200);
    assert.equal(
      (await replay.json().then((v) => v as ReturnType<typeof publicOperation>))
        .operationId,
      o.operationId,
    );
    assert.equal(
      (await s.prepare(1, 0, "mutation-1", { matrices: [] })).status,
      400,
    );
    assert.equal((await s.prepare(2, 0, "mutation-1")).status, 409);
    assert.equal((await s.request(`/${o.operationId}/file`)).status, 409);
    assert.equal(
      (await s.request(`/${o.operationId}/export`, "POST")).status,
      409,
    );
  } finally {
    await s.pg.close();
  }
});
test("full polling/model/export/file path separates preparation, PNG and native save events", async () => {
  const s = await setup();
  try {
    const o = await (
      await s.prepare()
    )
      .json()
      .then((v) => v as ReturnType<typeof publicOperation>);
    await s.tick("preview");
    let current = await s.read(o.operationId);
    assert.equal(current.previewState, "authoritative");
    assert.equal(current.exportState, "not-requested");
    assert.equal((await s.request(`/${o.operationId}/model`)).status, 200);
    assert.equal((await s.request(`/${o.operationId}/file`)).status, 409);
    assert.equal(
      (await s.request(`/${o.operationId}/export`, "POST")).status,
      202,
    );
    await s.request(`/${o.operationId}/export`, "POST");
    await s.tick("export");
    current = await s.read(o.operationId);
    assert.equal(current.exportState, "ready");
    assert.equal(s.state.exportCalls, 1);
    s.state.posterFail = true;
    await s.tick("poster");
    assert.equal((await s.read(o.operationId)).exportState, "ready");
    const file = await s.request(`/${o.operationId}/file`);
    assert.equal(file.status, 200);
    assert.equal(await file.text(), syntheticFbx.toString());
    assert.match(file.headers.get("Content-Disposition")!, /pose-r1.fbx/);
    assert.equal(file.headers.get("Cache-Control"), "private, no-store");
    assert.ok(s.state.events.includes("artifact_download_delivered"));
    assert.ok(!s.state.events.includes("export_completed"));
    assert.ok(!s.state.events.includes("native_save_completed"));
  } finally {
    await s.pg.close();
  }
});

for (const binary of [false, true]) test(`a transient poll 503 preserves the accepted work and exposes latency diagnostics (${binary ? "v2" : "v1"})`, async () => {
  const s = await setup();
  const headers = binary ? BINARY_CLIENT : {};
  try {
    const accepted = await s.prepare(1, 0, "mutation-1", {}, headers);
    assert.equal(accepted.status, 202);
    const op = await accepted.json() as ReturnType<typeof publicOperation>;
    s.state.resolveUnavailable = true;
    const failed = await s.request(`/${op.operationId}`);
    assert.equal(failed.status, 503);
    assert.equal(failed.headers.get("Retry-After"), "1");
    assert.equal((await s.read(op.operationId)).previewState, "solving");
    assert.equal(s.state.cancelCalls, 0);
    s.state.resolveUnavailable = false;
    await s.tick("preview");
    const recovered = await s.request(`/${op.operationId}`);
    assert.equal(recovered.status, 200);
    assert.match(recovered.headers.get("Server-Timing")!, /^bff_poll;dur=\d/);
    const current = await recovered.json() as ReturnType<typeof publicOperation>;
    assert.equal(current.operationId, op.operationId);
    assert.equal(current.previewState, "authoritative");
    assert.equal(s.state.solveCalls, 1);
    for (const event of ["artifact_revalidate", "artifact_converter_solve", "artifact_packet_validation"])
      assert(s.state.events.includes(event));
  } finally { await s.pg.close(); }
});
for (const binary of [false, true]) test(`latest wins: queued older revision never runs; late running response cannot publish (${binary ? "v2" : "v1"})`, async () => {
  const s = await setup();
  const headers = binary ? BINARY_CLIENT : {};
  try {
    const a = await (
      await s.prepare(1, 0, "mutation-1", {}, headers)
    )
      .json()
      .then((v) => v as ReturnType<typeof publicOperation>);
    const b = await (
      await s.prepare(2, 1, "mutation-2", {}, headers)
    )
      .json()
      .then((v) => v as ReturnType<typeof publicOperation>);
    await s.tick("preview");
    assert.deepEqual(s.state.sent, [2]);
    assert.equal((await s.request(`/${a.operationId}`)).status, 409);
    assert.equal((await s.read(b.operationId)).previewState, "authoritative");
    let release!: () => void;
    s.state.hold = new Promise<void>((r) => (release = r));
    const c = await (
      await s.prepare(3, 2, "mutation-3", {}, headers)
    )
      .json()
      .then((v) => v as ReturnType<typeof publicOperation>);
    const pending = s.tick("preview");
    while (s.state.solveCalls < 2) await new Promise((r) => setTimeout(r, 1));
    const d = await (
      await s.prepare(4, 3, "mutation-4", {}, headers)
    )
      .json()
      .then((v) => v as ReturnType<typeof publicOperation>);
    release();
    await pending;
    assert.equal((await s.request(`/${c.operationId}`)).status, 409);
    assert.equal((await s.read(d.operationId)).previewState, "solving");
    await s.tick("preview");
    assert.equal((await s.read(d.operationId)).previewState, "authoritative");
    assert.equal((await s.prepare(5, 2, "mutation-5", {}, headers)).status, 409);
  } finally {
    await s.pg.close();
  }
});
test("hand/refine/body/scope changes invalidate ready downloads, including changes during delivery", async () => {
  for (const changed of [
    "hands",
    "refine",
    "body",
    "shape",
    "scope",
    "camera",
    "lineage",
  ]) {
    const s = await setup();
    try {
      const o = await (
        await s.prepare()
      )
        .json()
        .then((v) => v as ReturnType<typeof publicOperation>);
      await s.tick("preview");
      await s.request(`/${o.operationId}/export`, "POST");
      await s.tick("export");
      let release!: () => void;
      s.state.fileHold = new Promise<void>((r) => (release = r));
      const delivery = s.request(`/${o.operationId}/file`);
      await new Promise((r) => setTimeout(r, 5));
      s.state.selection = changed;
      release();
      assert.equal((await delivery).status, 409, changed);
      assert.equal((await s.request(`/${o.operationId}`)).status, 409);
      assert.ok(!s.state.events.includes("artifact_download_delivered"));
    } finally {
      await s.pg.close();
    }
  }
});
test("cross-installation, expiry, cancellation, parent deletion and old poster pointer are fenced", async () => {
  const s = await setup();
  try {
    const o = await (
      await s.prepare()
    )
      .json()
      .then((v) => v as ReturnType<typeof publicOperation>);
    assert.equal(
      (await s.request(`/${o.operationId}`, "GET", undefined, "inst_other"))
        .status,
      404,
    );
    assert.equal((await s.request(`/${o.operationId}`, "DELETE")).status, 200);
    assert.equal((await s.request(`/${o.operationId}`, "DELETE")).status, 200);
    await s.tick("preview");
    assert.equal(s.state.solveCalls, 0);
    assert.equal((await s.request(`/${o.operationId}/file`)).status, 409);
    const b = await (
      await s.prepare(2, 1)
    )
      .json()
      .then((v) => v as ReturnType<typeof publicOperation>);
    await s.tick("preview");
    await s.request(`/${b.operationId}/export`, "POST");
    await s.tick("export");
    await s.tick("poster");
    assert.ok((await s.read(b.operationId)).poster);
    const old = await s.read(b.operationId);
    const c = await (
      await s.prepare(3, 2)
    )
      .json()
      .then((v) => v as ReturnType<typeof publicOperation>);
    assert.equal(
      await s.store.update(old, {
        poster: { sha256: hash("late"), renderer: "late" },
      }),
      null,
    );
    s.advance();
    assert.equal((await s.request(`/${c.operationId}`)).status, 410);
    await s.pg.query(`DELETE FROM jobs WHERE id=$1`, [job]);
    assert.equal((await s.request(`/${c.operationId}`)).status, 404);
  } finally {
    await s.pg.close();
  }
});

test("head recovery and asynchronous history archive survive artifact expiry; client frame is auxiliary only", async () => {
  const s = await setup();
  try {
    const initial = await s.request("?candidateId=candidate");
    assert.equal(
      ((await initial.json()) as { currentRevision: number }).currentRevision,
      0,
    );
    const prepared = await s.prepare(),
      op = (await prepared.json()) as ReturnType<typeof publicOperation>;
    await s.tick("preview");
    const current = await s.read(op.operationId);
    const png = Buffer.alloc(24);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
    png.writeUInt32BE(1, 16);
    png.writeUInt32BE(1, 20);
    const frame = {
      schemaVersion: HTTP_SCHEMA,
      revision: 1,
      stateHash: current.stateHash,
      cameraHash: hash("camera"),
      rendererVersion: "canvas-v1",
      imageSha256: (await import("../converter/client.js")).sha256Hex(png),
      pngBase64: png.toString("base64"),
      source: "client-canvas-ui-auxiliary",
    };
    const uploaded = await s.request(
      `/${op.operationId}/client-frame`,
      "POST",
      frame,
    );
    assert.equal(uploaded.status, 201);
    assert.equal(
      ((await uploaded.json()) as { fileSafetyEvidence: boolean })
        .fileSafetyEvidence,
      false,
    );
    assert.equal((await s.read(op.operationId)).poster, null);
    assert.equal(
      await s.store.frame({
        installationId: owner,
        jobId: job,
        personIndex: 0,
      }),
      null,
    );
    assert.equal(
      (await s.request(`/${op.operationId}/client-frame`, "POST", frame))
        .status,
      201,
    );
    assert.equal(s.state.auxiliary, 1);
    assert.equal(
      (
        await s.request(`/${op.operationId}/client-frame`, "POST", {
          ...frame,
          revision: 2,
        })
      ).status,
      409,
    );
    await s.request(`/${op.operationId}/export`, "POST");
    await s.tick("export");
    await s.tick("poster");
    const location = { installationId: owner, jobId: job, personIndex: 0 };
    assert.ok((await s.service.historyFrame(location)).bytes);
    s.advance();
    assert.equal((await s.request(`/${op.operationId}`)).status, 410);
    assert.ok((await s.service.historyFrame(location)).bytes);
    const head = await s.request("?candidateId=candidate");
    assert.equal(
      ((await head.json()) as { currentRevision: number }).currentRevision,
      1,
    );
    s.state.selection = "new hand";
    await assert.rejects(s.service.historyFrame(location), /NOT_FOUND/);
  } finally {
    await s.pg.close();
  }
});
test("simultaneous prepare compare-and-swap has one winner and distinct people keep their own head", async () => {
  const s = await setup();
  try {
    const attempts = await Promise.all([
      s.prepare(1, 0, "concurrent-a"),
      s.prepare(2, 0, "concurrent-b"),
    ]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), [202, 409]);
    const second = await s.app.request(
      `/v1/analysis/jobs/${job}/people/1/interactive-state`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schemaVersion: HTTP_SCHEMA,
          candidateId: "candidate",
          revision: 1,
          expectedRevision: 0,
          expectedStateHash: null,
          mutationId: "person-two",
        }),
      },
    );
    assert.equal(second.status, 202);
    const head0 = await s.store.currentHead({
        installationId: owner,
        jobId: job,
        personIndex: 0,
      }),
      head1 = await s.store.currentHead({
        installationId: owner,
        jobId: job,
        personIndex: 1,
      });
    assert.notEqual(head0?.operationId, head1?.operationId);
  } finally {
    await s.pg.close();
  }
});

for (const binary of [false, true]) test(`running cancellation aborts and fences late response; byte corruption never delivers (${binary ? "v2" : "v1"})`, async () => {
  const s = await setup();
  const headers = binary ? BINARY_CLIENT : {};
  try {
    const op = (await (await s.prepare(1, 0, "mutation-1", {}, headers)).json()) as ReturnType<
      typeof publicOperation
    >;
    let release!: () => void;
    s.state.hold = new Promise<void>((r) => (release = r));
    const running = s.tick("preview");
    while (!s.state.solveCalls) await new Promise((r) => setTimeout(r, 1));
    assert.equal((await s.request(`/${op.operationId}`, "DELETE")).status, 200);
    release();
    await running;
    assert.equal((await s.read(op.operationId)).previewState, "cancelled");
    assert.ok(!s.state.events.includes("artifact_prepare_ready"));
    s.state.hold = undefined;
    const next = (await (await s.prepare(2, 1, "mutation-2", {}, headers)).json()) as ReturnType<
      typeof publicOperation
    >;
    await s.tick("preview");
    s.state.invalidReceipt = true;
    await s.request(`/${next.operationId}/export`, "POST");
    await s.tick("export");
    const failed = await s.read(next.operationId);
    assert.equal(failed.previewState, "authoritative");
    assert.equal(failed.exportState, "failed");
    assert.equal((await s.request(`/${next.operationId}/model`, "GET", undefined, owner, headers)).status, 200);
    s.state.invalidReceipt = false;
    await s.request(`/${next.operationId}/export`, "POST");
    await s.tick("export");
    s.state.corruptFile = true;
    assert.equal((await s.request(`/${next.operationId}/file`)).status, 409);
    assert.ok(!s.state.events.includes("artifact_download_delivered"));
  } finally {
    await s.pg.close();
  }
});
test("a reclaimed lease rejects an old worker publication even without a new revision", async () => {
  const s = await setup();
  try {
    await s.prepare();
    const first = await s.store.claim("preview");
    assert.ok(first);
    await s.pg.query(
      `UPDATE interactive_operations SET lease_until=now()-interval '1 second' WHERE id=$1`,
      [first.op.operationId],
    );
    const second = await s.store.claim("preview");
    assert.ok(second);
    assert.notEqual(first.leaseId, second.leaseId);
    assert.equal(
      await s.store.update(first.op, { previewState: "error" }, first.leaseId),
      null,
    );
    assert.ok(
      await s.store.update(
        second.op,
        { previewState: "error" },
        second.leaseId,
      ),
    );
  } finally {
    await s.pg.close();
  }
});

test("lost Converter snapshot revokes durable ready and head recovery permits a new revision", async () => {
  const s = await setup();
  try {
    const op = (await (await s.prepare()).json()) as ReturnType<
      typeof publicOperation
    >;
    await s.tick("preview");
    await s.request(`/${op.operationId}/export`, "POST");
    await s.tick("export");
    assert.equal((await s.read(op.operationId)).exportState, "ready");
    s.service.deps.worker.file = async () => {
      throw new InteractiveError("INTERACTIVE_EXPIRED", 410);
    };
    assert.equal((await s.request(`/${op.operationId}/file`)).status, 410);
    assert.equal((await s.read(op.operationId)).previewState, "superseded");
    const head = (await (await s.request("?candidateId=candidate")).json()) as {
      operation: unknown;
      currentRevision: number;
      currentStateHash: string;
    };
    assert.equal(head.operation, null);
    assert.equal(head.currentRevision, 1);
    assert.equal(
      (
        await s.prepare(2, 1, "restart-recovery", {
          expectedStateHash: head.currentStateHash,
        })
      ).status,
      202,
    );
  } finally {
    await s.pg.close();
  }
});


test("zero keeps legacy identity and mutation reuse; malformed and unsupported appearance fail before work", async () => {
  const s = await setup();
  try {
    const op = await (await s.prepare()).json() as ReturnType<typeof publicOperation>;
    const replay = await s.prepare(1, 0, "mutation-1", { appearance: { version: "fbx-outline-v1", width: 0 } });
    assert.equal(replay.status, 200);
    assert.equal((await replay.json() as typeof op).operationId, op.operationId);
    assert.ok(!("appearance" in op));
    for (const appearance of [null, {}, { version: "v2", width: 1 }, { version: "fbx-outline-v1", width: "1" },
      { version: "fbx-outline-v1", width: true }, { version: "fbx-outline-v1", width: -1 },
      { version: "fbx-outline-v1", width: 2.1 }, { version: "fbx-outline-v1", width: 1, color: "black" }]) {
      assert.equal((await s.prepare(2, 1, "invalid-outline", { appearance })).status, 400);
    }
    assert.equal((await s.prepare(2, 1, "blocked-outline", { appearance: { version: "fbx-outline-v1", width: 1 } })).status, 503);
    assert.equal(s.state.solveCalls, 0);
    assert.equal((await s.read(op.operationId)).previewState, "solving", "failed new preparation retains previous operation");
    const head = await (await s.request("?candidateId=candidate")).json() as { appearanceExport: { available: boolean } };
    assert.equal(head.appearanceExport.available, false);
  } finally { await s.pg.close(); }
});

test("nonzero appearance versions final artifact and head; repeated export reuses the current result", async () => {
  const s = await setup();
  try {
    s.state.outlineAvailable = true;
    const appearance = { version: "fbx-outline-v1", width: 1 };
    const op = await (await s.prepare(1, 0, "outline-first", { appearance })).json() as ReturnType<typeof publicOperation>;
    assert.deepEqual(op.appearance, appearance);
    await s.tick("preview");
    await s.request(`/${op.operationId}/export`, "POST");
    await s.tick("export");
    const current = await s.read(op.operationId);
    assert.equal(current.exportState, "ready");
    const ready = publicOperation(current);
    assert.equal(ready.exportReceipt?.artifactSha256, sha256Hex(Buffer.concat([syntheticFbx, Buffer.from("!")])));
    assert.equal(ready.exportReceipt?.artifactBytes, syntheticFbx.length + 1);
    const file = await s.request(`/${op.operationId}/file`);
    assert.equal(file.status, 200);
    assert.equal(await file.text(), syntheticFbx.toString() + "!");
    assert.equal(file.headers.get("X-Standin-Artifact-Contract"), "outlined-fbx-v1");
    assert.equal(file.headers.get("X-Standin-Artifact-SHA256"), sha256Hex(Buffer.concat([syntheticFbx, Buffer.from("!")])));
    await s.request(`/${op.operationId}/export`, "POST");
    await s.tick("export");
    assert.equal(s.state.exportCalls, 1);
    assert.equal(s.state.outlineCalls, 1);
    s.state.corruptOutlineFile = true;
    assert.equal((await s.request(`/${op.operationId}/file`)).status, 409);
    s.state.corruptOutlineFile = false;
    const legacyHead = await (await s.request("?candidateId=candidate")).json() as { operation: unknown };
    assert.equal(legacyHead.operation, null);
    const matchingHead = await (await s.request("?" + new URLSearchParams({ candidateId: "candidate", appearance: JSON.stringify(appearance) }))).json() as { operation: { operationId: string } };
    assert.equal(matchingHead.operation.operationId, op.operationId);
    assert.equal((await s.prepare(2, 1, "outline-first", { appearance: { ...appearance, width: 2 } })).status, 409);
    const next = await s.prepare(2, 1, "outline-next", { appearance: { ...appearance, width: 2 } });
    assert.equal(next.status, 202);
    assert.equal((await s.request(`/${op.operationId}/file`)).status, 409);
  } finally { await s.pg.close(); }
});

test("appearance changes or cancel fence late postprocessing and download responses", async () => {
  for (const cancel of [false, true]) {
    const s = await setup();
    try {
      s.state.outlineAvailable = true;
      const appearance = { version: "fbx-outline-v1", width: 1 };
      const op = await (await s.prepare(1, 0, "late-outline", { appearance })).json() as ReturnType<typeof publicOperation>;
      await s.tick("preview");
      await s.request(`/${op.operationId}/export`, "POST");
      let release!: () => void;
      s.state.outlineHold = new Promise<void>(r => release = r);
      const pending = s.tick("export");
      while (!s.state.outlineCalls) await new Promise(r => setTimeout(r, 1));
      if (cancel) await s.request(`/${op.operationId}`, "DELETE");
      else assert.equal((await s.prepare(2, 1, "new-outline", { appearance: { ...appearance, width: 2 } })).status, 202);
      release(); await pending;
      assert.equal((await s.request(`/${op.operationId}/file`)).status, 409);
      assert.ok(!s.state.events.includes("artifact_download_delivered"));
    } finally { await s.pg.close(); }
  }
  const s = await setup();
  try {
    s.state.outlineAvailable = true;
    const appearance = { version: "fbx-outline-v1", width: .5 };
    const op = await (await s.prepare(1, 0, "download-old", { appearance })).json() as ReturnType<typeof publicOperation>;
    await s.tick("preview"); await s.request(`/${op.operationId}/export`, "POST"); await s.tick("export");
    let release!: () => void;
    s.state.fileHold = new Promise<void>(r => release = r);
    const pending = s.request(`/${op.operationId}/file`);
    await new Promise(r => setTimeout(r, 5));
    await s.prepare(2, 1, "download-new", { appearance: { ...appearance, width: 2 } });
    release(); assert.equal((await pending).status, 409);
    assert.ok(!s.state.events.includes("artifact_download_delivered"));
  } finally { await s.pg.close(); }
});

test("operation export validates snapshot body and refuses ignored appearance fields or URL overrides", async () => {
  const s = await setup();
  try {
    const op = await (await s.prepare()).json() as ReturnType<typeof publicOperation>;
    await s.tick("preview");
    const ready = await s.read(op.operationId);
    assert.equal((await s.request(`/${op.operationId}/export`, "POST", { revision: ready.revision, stateHash: ready.stateHash })).status, 202);
    for (const body of [
      { revision: ready.revision, stateHash: ready.stateHash, appearance: { version: "fbx-outline-v1", width: 1 } },
      { outlineWidth: 1 }, { unsupportedField: true },
    ]) assert.equal((await s.request(`/${op.operationId}/export`, "POST", body)).status, 400);
    assert.equal((await s.request(`/${op.operationId}/export`, "POST", { revision: 2, stateHash: ready.stateHash })).status, 409);
    await s.tick("export");
    assert.equal((await s.request(`/${op.operationId}/file?appearance=` + encodeURIComponent(JSON.stringify({ version: "fbx-outline-v1", width: 1 })))).status, 400);
    assert.equal((await s.request(`/${op.operationId}/file`)).status, 200);
  } finally { await s.pg.close(); }
});


test("explicit zero head support is identical to omitted appearance", async () => {
  const s = await setup();
  try {
    s.service.deps.outline!.check = async (_selection, appearance) => { assert.equal(appearance, undefined); };
    const omitted = await (await s.request("?candidateId=candidate")).json();
    const zero = await (await s.request("?" + new URLSearchParams({ candidateId: "candidate", appearance: JSON.stringify({ version: "fbx-outline-v1", width: 0 }) }))).json();
    assert.deepEqual(zero, omitted);
  } finally { await s.pg.close(); }
});

const flesh = { version: "fbx-skin-v1", id: "flesh" };
const guide = { version: "fbx-skin-v1", id: "flesh-guide" };
test("default skin/zero preserve omitted request, operation and original file bytes; strict new skin never expands outline-v1", async () => {
  const s = await setup();
  try {
    const op = await (await s.prepare()).json() as ReturnType<typeof publicOperation>;
    const replay = await s.prepare(1, 0, "mutation-1", { skin: { version: "fbx-skin-v1", id: "default" }, appearance: { version: "fbx-outline-v1", width: 0 } });
    assert.equal(replay.status, 200); assert.equal((await replay.json() as typeof op).operationId, op.operationId);
    assert.ok(!("skin" in await s.read(op.operationId)));
    for (const skin of [null, {}, { ...flesh, version: "v2" }, { ...flesh, id: "personal" }, { ...flesh, url: "https://untrusted.invalid/skin.png" }, { ...flesh, path: "../skin.png" }])
      assert.equal((await s.prepare(2, 1, "invalid-skin", { skin })).status, 400);
    assert.equal((await s.prepare(2, 1, "smuggled-skin", { appearance: { version: "fbx-outline-v1", width: 1, skin: flesh } })).status, 400);
    assert.equal((await s.prepare(2, 1, "disabled-skin", { skin: flesh })).status, 503);
    await s.tick("preview"); await s.request(`/${op.operationId}/export`, "POST"); await s.tick("export");
    const file = await s.request(`/${op.operationId}/file`);
    assert.equal(file.status, 200); assert.deepEqual(Buffer.from(await file.arrayBuffer()), syntheticFbx);
    assert.equal(s.state.skinCalls, 0); assert.equal(s.state.outlineCalls, 0);
    const omitted = await (await s.request("?candidateId=candidate")).json();
    const zero = await (await s.request("?" + new URLSearchParams({ candidateId: "candidate", skin: JSON.stringify({ ...flesh, id: "default" }), appearance: JSON.stringify({ version: "fbx-outline-v1", width: 0 }) }))).json();
    assert.deepEqual(zero, omitted);
  } finally { await s.pg.close(); }
});

test("skin-only and skin+outline retain original base proof and deliver the exact chained final artifact", async () => {
  for (const combined of [false, true]) {
    const s = await setup();
    try {
      s.state.skinAvailable = s.state.outlineAvailable = true;
      const appearance = combined ? { version: "fbx-outline-v1", width: .65 } : undefined;
      const op = await (await s.prepare(1, 0, "skin-chain", { skin: guide, ...(appearance ? { appearance } : {}) })).json() as ReturnType<typeof publicOperation>;
      await s.tick("preview"); await s.request(`/${op.operationId}/export`, "POST"); await s.tick("export");
      const current = await s.read(op.operationId), ready = publicOperation(current);
      assert.equal(current.exportState, "ready");
      assert.equal(current.receipt!.artifactSha256, sha256Hex(syntheticFbx));
      assert.equal(current.skinReceipt!.sourceArtifactSha256, current.receipt!.artifactSha256);
      if (combined) assert.equal(current.outlineReceipt!.sourceArtifactSha256, current.skinReceipt!.artifactSha256);
      const expected = Buffer.concat([syntheticFbx, Buffer.from("|skin:flesh-guide" + (combined ? "!" : ""))]);
      const file = await s.request(`/${op.operationId}/file`);
      assert.equal(file.status, 200); assert.deepEqual(Buffer.from(await file.arrayBuffer()), expected);
      assert.equal(file.headers.get("X-Standin-Artifact-Contract"), combined ? "outlined-fbx-v1" : "textured-fbx-v1");
      assert.equal(file.headers.get("X-Standin-Artifact-SHA256"), sha256Hex(expected));
      assert.equal(ready.exportReceipt?.artifactSha256, sha256Hex(expected));
      assert.deepEqual(ready.exportReceipt?.skin, guide); assert.ok(ready.exportReceipt?.skinProof);
      await s.request(`/${op.operationId}/export`, "POST"); await s.tick("export");
      assert.equal(s.state.skinCalls, 1); assert.equal(s.state.outlineCalls, combined ? 1 : 0);
      const mismatch = await (await s.request("?candidateId=candidate")).json() as { operation: unknown };
      assert.equal(mismatch.operation, null);
      const head = await (await s.request("?" + new URLSearchParams({ candidateId: "candidate", skin: JSON.stringify(guide), ...(appearance ? { appearance: JSON.stringify(appearance) } : {}) }))).json() as { operation: { operationId: string }; skinExport: { available: boolean } };
      assert.equal(head.operation.operationId, op.operationId); assert.equal(head.skinExport.available, true);
      s.state.corruptSkinFile = true;
      assert.equal((await s.request(`/${op.operationId}/file`)).status, 409);
    } finally { await s.pg.close(); }
  }
});

test("skin asset reads remain fenced against approval changes during the read", async () => {
  const s = await setup();
  try {
    const { model } = decodeTyped(JSON.parse(protocolFixture.packet.canonicalState)) as {
      model: { meshes: { name: string; positions: unknown[]; triangles: number[][] }[]; bones: unknown[] };
    };
    const mesh = model.meshes[0], assetSha = sha256Hex(Buffer.from("preview"));
    const { body } = protocolFixture.receipt.identity;
    s.state.skinAvailable = true;
    s.state.skinPreview = {
      schema: "skin-preview-v1", skin: { version: "fbx-skin-v1", id: "flesh" },
      assetVersion: "fixture", assetManifestSha256: hash("approved"),
      compatibility: { characterId: body.characterId, characterSha256: body.characterSha256,
        previewMesh: mesh.name, vertices: mesh.positions.length, bones: model.bones.length,
        trianglesSha256: hash(mesh.triangles), weightsSha256: hash("weights"), polygonIndicesSha256: hash("indices") },
      uv: { sha256: hash("uv"), bytes: 20 }, texture: { sha256: assetSha, bytes: 7 },
    };
    const op = await (await s.prepare(1, 0, "skin-asset-race", { skin: flesh })).json() as ReturnType<typeof publicOperation>;
    await s.tick("preview");
    assert.equal((await s.read(op.operationId)).previewState, "authoritative");
    const url = `/${op.operationId}/skin-assets/${assetSha}`;
    const good = await s.request(url);
    assert.equal(good.status, 200);
    assert.equal(await good.text(), "preview");
    s.state.onSkinAssetRead = () => { s.state.skinAsset = "replacement asset"; };
    const stale = await s.request(url);
    assert.equal(stale.status, 409);
    assert.equal(s.state.skinAssetReads, 2);
    assert.equal(stale.headers.get("X-Skin-Asset-SHA256"), null);
  } finally { await s.pg.close(); }
});

test("skin revisions/cancellation/base-state changes fence late skin publication and held downloads", async () => {
  for (const action of ["skin", "cancel", "body/pose/hand/refine"]) {
    const s = await setup();
    try {
      s.state.skinAvailable = true;
      const op = await (await s.prepare(1, 0, "skin-pending", { skin: flesh })).json() as ReturnType<typeof publicOperation>;
      await s.tick("preview"); await s.request(`/${op.operationId}/export`, "POST");
      let release!: () => void;
      s.state.skinHold = new Promise<void>(r => release = r);
      const pending = s.tick("export");
      while (!s.state.skinCalls) await new Promise(r => setTimeout(r, 1));
      if (action === "skin") assert.equal((await s.prepare(2, 1, "skin-new", { skin: guide })).status, 202);
      else if (action === "cancel") await s.request(`/${op.operationId}`, "DELETE");
      else s.state.selection = "changed body/pose/hand/refine source";
      release(); await pending;
      assert.equal((await s.request(`/${op.operationId}/file`)).status, 409);
      assert.ok(!s.state.events.includes("artifact_download_delivered"));
    } finally { await s.pg.close(); }
  }
  const s = await setup();
  try {
    s.state.skinAvailable = true;
    const op = await (await s.prepare(1, 0, "skin-download", { skin: flesh })).json() as ReturnType<typeof publicOperation>;
    await s.tick("preview"); await s.request(`/${op.operationId}/export`, "POST"); await s.tick("export");
    let release!: () => void; s.state.fileHold = new Promise<void>(r => release = r);
    const pending = s.request(`/${op.operationId}/file`); await new Promise(r => setTimeout(r, 5));
    await s.prepare(2, 1, "skin-download-new", { skin: guide }); release();
    assert.equal((await pending).status, 409); assert.ok(!s.state.events.includes("artifact_download_delivered"));
  } finally { await s.pg.close(); }
});

test("skin source mismatch cannot publish combined ready, and skin URL/export overrides are rejected", async () => {
  const s = await setup();
  try {
    s.state.skinAvailable = s.state.outlineAvailable = true; s.state.skinReceiptCorrupt = true;
    const op = await (await s.prepare(1, 0, "skin-bad-chain", { skin: flesh, appearance: { version: "fbx-outline-v1", width: 1 } })).json() as ReturnType<typeof publicOperation>;
    await s.tick("preview"); await s.request(`/${op.operationId}/export`, "POST"); await s.tick("export");
    const current = await s.read(op.operationId);
    assert.equal(current.exportState, "failed"); assert.equal(current.errorCode, "SKIN_BINDING_MISMATCH");
    assert.equal(s.state.outlineCalls, 0); assert.equal(publicOperation(current).fileUrl, null);
    for (const query of ["skin={}", "skinUrl=https://untrusted.invalid/skin.png", "skin={}&skin={}"])
      assert.equal((await s.request(`/${op.operationId}/file?${query}`)).status, 400);
    assert.equal((await s.request(`/${op.operationId}/export`, "POST", { revision: current.revision, stateHash: current.stateHash, skin: flesh })).status, 400);
    assert.equal((await s.request("?candidateId=candidate&skinUrl=bad")).status, 400);
  } finally { await s.pg.close(); }
});

test("skin choices keep independent person heads and never grant another installation download authority", async () => {
  const s = await setup();
  try {
    s.state.skinAvailable = true;
    const a = await (await s.prepare(1, 0, "person0-skin", { skin: flesh })).json() as ReturnType<typeof publicOperation>;
    const base = `/v1/analysis/jobs/${job}/people/1/interactive-state`;
    const bResponse = await s.app.request(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      schemaVersion: HTTP_SCHEMA, candidateId: "candidate", skin: guide, revision: 1, expectedRevision: 0, expectedStateHash: null, mutationId: "person1-skin" }) });
    assert.equal(bResponse.status, 202);
    const b = await bResponse.json() as typeof a;
    await s.tick("preview"); await s.tick("preview");
    await s.request(`/${a.operationId}/export`, "POST");
    await s.app.request(`${base}/${b.operationId}/export`, { method: "POST" });
    await s.tick("export"); await s.tick("export");
    assert.equal((await s.request(`/${a.operationId}/file`)).status, 200);
    assert.equal((await s.app.request(`${base}/${b.operationId}/file`)).status, 200);
    assert.equal((await s.request(`/${b.operationId}/file`)).status, 404);
    assert.equal((await s.request(`/${a.operationId}/file`, "GET", undefined, "inst_other")).status, 404);
    await s.prepare(2, 1, "person0-new-skin", { skin: guide });
    assert.equal((await s.request(`/${a.operationId}/file`)).status, 409);
    assert.equal((await s.app.request(`${base}/${b.operationId}/file`)).status, 200);
  } finally { await s.pg.close(); }
});

test("approved asset replacement invalidates ready skin bytes and changes the next request identity", async () => {
  const s = await setup();
  try {
    s.state.skinAvailable = true;
    const op = await (await s.prepare(1, 0, "asset-before", { skin: flesh })).json() as ReturnType<typeof publicOperation>;
    await s.tick("preview"); await s.request(`/${op.operationId}/export`, "POST"); await s.tick("export");
    assert.equal((await s.request(`/${op.operationId}/file`)).status, 200);
    s.state.skinAsset = "replacement manifest/version/UV/runtime";
    assert.equal((await s.request(`/${op.operationId}/file`)).status, 409);
    const next = await (await s.prepare(2, 1, "asset-after", { skin: flesh })).json() as typeof op;
    assert.notEqual(next.selectionHash, op.selectionHash);
    s.state.skinAvailable = false;
    const head = await (await s.request("?" + new URLSearchParams({ candidateId: "candidate", skin: JSON.stringify(flesh) }))).json() as { operation: unknown; skinExport: { available: boolean; supportedIds: string[] } };
    assert.equal(head.operation, null); assert.equal(head.skinExport.available, false); assert.deepEqual(head.skinExport.supportedIds, ["default"]);
  } finally { await s.pg.close(); }
});

test("head checks skin support for half and bust, and rejects head scopes before Converter", async () => {
  const s = await setup();
  type Head = { operation: unknown; skinExport: { available: boolean; supportedIds: string[] }; skinUnavailable?: unknown };
  const head = async (skin?: unknown) => await (await s.request("?" + new URLSearchParams({ candidateId: "candidate",
    ...(skin ? { skin: JSON.stringify(skin) } : {}) }))).json() as Head;
  try {
    let body = await head(flesh);
    assert.deepEqual(body.skinExport, { version: "fbx-skin-v1", available: false, supportedIds: ["default"] });
    assert.deepEqual(body.skinUnavailable, { code: "SKIN_NOT_CSP_CERTIFIED" });
    s.state.skinCheckError = new Error("socket reset");
    assert.deepEqual((await head(flesh)).skinUnavailable, { code: "SKIN_UNAVAILABLE" });
    s.state.skinCheckError = new InteractiveError("INTERACTIVE_SUPERSEDED", 409);
    assert.deepEqual((await head(flesh)).skinUnavailable, { code: "SKIN_UNAVAILABLE" });
    s.state.skinCheckError = new InteractiveError("SKIN_UV_INCOMPATIBLE");
    assert.deepEqual((await head(flesh)).skinUnavailable, { code: "SKIN_UV_INCOMPATIBLE" });
    s.state.skinCheckError = undefined; s.state.skinAvailable = true;
    body = await head(flesh);
    // Clients up to 2.10.4 parse skinExport strictly: an available capability gains no keys.
    assert.deepEqual(Object.keys(body.skinExport).sort(), ["available", "supportedIds", "version"]);
    assert.equal(body.skinExport.available, true); assert.ok(!("skinUnavailable" in body));
    for (const scope of ["half", "bust"] as const) {
      s.state.scope = scope; s.state.skinChecks = 0;
      assert.equal((await head(flesh)).skinExport.available, true);
      assert.equal(s.state.skinChecks, 1);
    }
    for (const scope of ["shoulder_head", "head"] as const) {
      s.state.scope = scope; s.state.skinChecks = 0;
      for (const skin of [flesh, undefined]) {
        body = await head(skin);
        assert.deepEqual(body.skinExport, { version: "fbx-skin-v1", available: false, supportedIds: ["default"] });
        assert.deepEqual(body.skinUnavailable, { code: "SKIN_UNSUPPORTED", outputScope: scope });
      }
      assert.equal(s.state.skinChecks, 0);
    }
    // The cropped default-skin pose still prepares; only nondefault skins are refused.
    assert.equal((await s.prepare(1, 0, "cropped-default")).status, 202);
    assert.equal((await head()).operation === null, false);
    assert.equal((await head(flesh)).operation, null);
  } finally { await s.pg.close(); }
});

const BINARY_CLIENT = { "X-Standin-Interactive-Protocol": "pose-body-only-v1, solved-state-binary-v2" };
const V2_MEDIA = "application/vnd.standin.solved-pose-state-v2";
const V1_MEDIA = "application/vnd.standin.solved-pose-state-v1+json";
test("binary client: Converter v2 state is fully validated once, then delivered as exact bytes with v2 headers", async () => {
  const s = await setup();
  try {
    const op = await (await s.prepare(1, 0, "binary-1", {}, BINARY_CLIENT)).json() as ReturnType<typeof publicOperation>;
    assert.equal(Object.hasOwn(op, "stateEncoding"), false); // public operation contract unchanged
    assert.equal((await s.read(op.operationId)).requestedStateEncoding, "standin-binary-f64le-v2");
    await s.tick("preview");
    const solved = await s.read(op.operationId);
    const expected = fixtureBinaryState(solved);
    assert.deepEqual(s.state.solveOptions, [{ stateEncoding: "standin-binary-f64le-v2" }]);
    assert.deepEqual(s.state.modelMedia, [V2_MEDIA]);
    assert.equal(solved.previewState, "authoritative");
    assert.equal(solved.stateEncoding, "standin-binary-f64le-v2");
    assert.equal(solved.stateHash, expected.packet.stateHash);
    assert.equal(solved.snapshotProof?.modelSha256, expected.packet.modelSha256);
    for (const event of ["artifact_converter_solve", "artifact_converter_model", "artifact_packet_validation"])
      assert(s.state.events.includes(event), event);
    const model = await s.request(`/${op.operationId}/model`, "GET", undefined, owner, BINARY_CLIENT);
    assert.equal(model.status, 200);
    assert.equal(model.headers.get("Content-Type"), V2_MEDIA);
    assert.equal(model.headers.get("X-Standin-State-Hash"), solved.stateHash);
    assert.equal(model.headers.get("X-Standin-Revision"), "1");
    assert.equal(model.headers.get("Cache-Control"), "private, no-store");
    const body = Buffer.from(await model.arrayBuffer());
    assert.deepEqual(body, expected.bytes);
    assert.equal(sha256Hex(body), solved.stateHash);
    assert.deepEqual(s.state.modelMedia.at(-1), V2_MEDIA);
    // A client without the token never receives binary bytes (e.g. app downgrade).
    const legacy = await s.request(`/${op.operationId}/model`);
    assert.equal(legacy.status, 426);
    assert.equal((await legacy.json() as { error: { code: string } }).error.code, "INTERACTIVE_PROTOCOL_REQUIRED");
    // Export receipts carry the v2 stateHash and v2 model digest; the existing binding accepts them.
    assert.equal((await s.request(`/${op.operationId}/export`, "POST", undefined, owner, BINARY_CLIENT)).status, 202);
    await s.tick("export");
    const ready = await s.read(op.operationId);
    assert.equal(ready.exportState, "ready");
    assert.equal(ready.receipt?.packetModelSha256, expected.packet.modelSha256);
    assert.equal((await s.request(`/${op.operationId}/file`, "GET", undefined, owner, BINARY_CLIENT)).status, 200);
    // No v1 atlas exists for binary states: same 409 as the Converter's answer, without calling it.
    const variants = await s.request(`/${op.operationId}/variants`, "GET", undefined, owner, BINARY_CLIENT);
    assert.equal(variants.status, 409);
    assert.equal((await variants.json() as { error: { code: string } }).error.code, "CONVERTER_INTEGRITY");
    assert.equal(s.state.variantsCalls, 0);
    // Changed Converter bytes are refused on delivery.
    s.state.corruptBinary = true;
    const corrupt = await s.request(`/${op.operationId}/model`, "GET", undefined, owner, BINARY_CLIENT);
    assert.equal(corrupt.status, 409);
    assert.equal((await corrupt.json() as { error: { code: string } }).error.code, "CONVERTER_INTEGRITY");
  } finally { await s.pg.close(); }
});
test("an older Converter or its kill switch answering v1 falls back to the unchanged v1 path", async () => {
  const s = await setup();
  try {
    s.state.converterBinary = false;
    const op = await (await s.prepare(1, 0, "binary-fallback", {}, BINARY_CLIENT)).json() as ReturnType<typeof publicOperation>;
    await s.tick("preview");
    const solved = await s.read(op.operationId);
    assert.deepEqual(s.state.solveOptions, [{ stateEncoding: "standin-binary-f64le-v2" }]);
    assert.deepEqual(s.state.modelMedia, []); // v1 packets carry canonicalState inline
    assert.equal(solved.previewState, "authoritative");
    assert.equal(solved.stateEncoding, "typed-f64be-json-v1");
    assert.equal(solved.stateHash, fixturePacket(solved).stateHash);
    assert(s.state.events.includes("artifact_state_encoding_fallback"));
    const model = await s.request(`/${op.operationId}/model`, "GET", undefined, owner, BINARY_CLIENT);
    assert.equal(model.status, 200);
    assert.equal(model.headers.get("Content-Type"), V1_MEDIA);
    assert.deepEqual(JSON.parse(await model.text()), fixturePacket(solved));
    assert.equal(s.state.modelMedia.at(-1), undefined);
    assert.equal((await s.request(`/${op.operationId}/variants`, "GET", undefined, owner, BINARY_CLIENT)).status, 409); // not ready yet
    await s.request(`/${op.operationId}/export`, "POST", undefined, owner, BINARY_CLIENT);
    await s.tick("export");
    assert.equal((await s.request(`/${op.operationId}/variants`, "GET", undefined, owner, BINARY_CLIENT)).status, 200);
    assert.equal(s.state.variantsCalls, 1);
  } finally { await s.pg.close(); }
});
test("old clients and the operator switch keep the exact v1 request; switch-off also stops queued binary work", async () => {
  const s = await setup();
  try {
    const legacy = await (await s.prepare(1, 0, "legacy-client")).json() as ReturnType<typeof publicOperation>;
    assert.equal((await s.read(legacy.operationId)).requestedStateEncoding, "typed-f64be-json-v1");
    await s.tick("preview");
    assert.deepEqual(s.state.solveOptions, []); // three-argument v1 solve, no encoding header
    const model = await s.request(`/${legacy.operationId}/model`);
    assert.equal(model.headers.get("Content-Type"), V1_MEDIA);
    assert.equal(s.state.modelMedia.at(-1), undefined);
    s.state.binaryEnabled = false;
    const off = await (await s.prepare(2, 1, "switch-off", {}, BINARY_CLIENT)).json() as ReturnType<typeof publicOperation>;
    assert.equal((await s.read(off.operationId)).requestedStateEncoding, "typed-f64be-json-v1");
    await s.tick("preview");
    assert.deepEqual(s.state.solveOptions, []);
    s.state.binaryEnabled = true;
    const queued = await (await s.prepare(3, 2, "switch-later", {}, BINARY_CLIENT)).json() as ReturnType<typeof publicOperation>;
    assert.equal((await s.read(queued.operationId)).requestedStateEncoding, "standin-binary-f64le-v2");
    s.state.binaryEnabled = false;
    await s.tick("preview");
    assert.deepEqual(s.state.solveOptions, []);
    const solved = await s.read(queued.operationId);
    assert.equal(solved.previewState, "authoritative");
    assert.equal(solved.stateEncoding, "typed-f64be-json-v1");
    assert.equal((await s.request(`/${queued.operationId}/model`, "GET", undefined, owner, BINARY_CLIENT)).headers.get("Content-Type"), V1_MEDIA);
  } finally { await s.pg.close(); }
});
test("operations without encoding fields (older rows, or published by an older BFF replica) stay v1", async () => {
  const s = await setup();
  try {
    // Row prepared before this change: no requestedStateEncoding, so the exact v1 solve.
    const before = await (await s.prepare(1, 0, "pre-binary-row", {}, BINARY_CLIENT)).json() as ReturnType<typeof publicOperation>;
    await s.pg.query("UPDATE interactive_operations SET value=value-'requestedStateEncoding' WHERE id=$1", [before.operationId]);
    assert.equal(Object.hasOwn(await s.read(before.operationId), "requestedStateEncoding"), false);
    await s.tick("preview");
    assert.deepEqual(s.state.solveOptions, []);
    assert.equal((await s.read(before.operationId)).previewState, "authoritative");
    let model = await s.request(`/${before.operationId}/model`, "GET", undefined, owner, BINARY_CLIENT);
    assert.equal(model.status, 200);
    assert.equal(model.headers.get("Content-Type"), V1_MEDIA);
    // Binary requested, but an older replica (rolling deploy/rollback) solved and published v1
    // without writing stateEncoding: the published bytes are still served as v1.
    const mixed = await (await s.prepare(2, 1, "older-replica", {}, BINARY_CLIENT)).json() as ReturnType<typeof publicOperation>;
    s.state.binaryEnabled = false;
    await s.tick("preview");
    await s.pg.query("UPDATE interactive_operations SET value=value-'stateEncoding' WHERE id=$1", [mixed.operationId]);
    const published = await s.read(mixed.operationId);
    assert.equal(published.requestedStateEncoding, "standin-binary-f64le-v2");
    assert.equal(Object.hasOwn(published, "stateEncoding"), false);
    model = await s.request(`/${mixed.operationId}/model`, "GET", undefined, owner, BINARY_CLIENT);
    assert.equal(model.status, 200);
    assert.equal(model.headers.get("Content-Type"), V1_MEDIA);
    assert.deepEqual(JSON.parse(await model.text()), fixturePacket(published));
    // The encoding is fixed with stateHash: no later update may change or add it on its own.
    await assert.rejects(s.store.update(published, { stateEncoding: "standin-binary-f64le-v2" }), /CONVERTER_INTEGRITY/);
    await assert.rejects(s.store.update(published, { stateHash: published.stateHash, stateEncoding: "standin-binary-f64le-v2" }), /CONVERTER_INTEGRITY/);
  } finally { await s.pg.close(); }
});
test("binary publication fails closed on tampered metadata, bytes or a skipped encoding echo", async () => {
  for (const tamper of ["length", "bytes", "echo", "unrequested"] as const) {
    const s = await setup();
    try {
      const worker = s.service.deps.worker, solve = worker.solve, model = worker.model;
      if (tamper === "length") worker.solve = async (...args) => { const r = await solve(...args);
        return { ...r, packet: { ...(r.packet as object), stateBytes: (r.packet as { stateBytes: number }).stateBytes + 8 } }; };
      if (tamper === "bytes") worker.model = async (...args) => { const b = Buffer.from(await model(...args)); b[200] ^= 1; return b; };
      if (tamper === "echo") worker.solve = async (...args) => ({ ...await solve(...args), stateEncoding: "typed-f64be-json-v1" });
      // A binary packet for an operation that did not request it (old client) is refused.
      if (tamper === "unrequested") worker.solve = async (_s, op) => ({ snapshotId: "snapshot", packet: fixtureBinaryState(op).packet });
      const op = await (await s.prepare(1, 0, `tamper-${tamper}`, {}, tamper === "unrequested" ? {} : BINARY_CLIENT)).json() as ReturnType<typeof publicOperation>;
      await s.tick("preview");
      const failed = await s.read(op.operationId);
      assert.equal(failed.previewState, "error", tamper);
      assert.equal(failed.errorCode, "CONVERTER_INTEGRITY", tamper);
      assert.equal(failed.stateHash, null, tamper);
      assert(s.state.events.includes("artifact_prepare_failed"), tamper);
    } finally { await s.pg.close(); }
  }
});
