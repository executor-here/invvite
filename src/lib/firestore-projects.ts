import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import {
  deleteProjectAssetsApi,
  promoteProjectAssetsApi,
  signAssetKeysApi,
  type ProjectUpsertPayload,
} from './studio-api';
import type {
  GeneratedAssetItem,
  RevisionEntry,
  StoredProjectMessage,
  StudioProjectRecord,
  StudioProjectSummary,
} from './studio-logic';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function toIsoString(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value) return value;
  return new Date().toISOString();
}

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
}

function generateProjectId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `proj_${Date.now().toString(36)}_${rand}`;
}

const VALID_STATUSES = new Set(['draft', 'moodboard', 'approved', 'generated']);

function clampStatus(status: string): string {
  return VALID_STATUSES.has(status) ? status : 'approved';
}

function sanitizeOptionalKey(key: string | null | undefined): string | null {
  if (!key) return null;
  return String(key).trim().slice(0, 320) || null;
}

export async function listProjectsFirestore(
  token: string,
  uid: string,
  maxItems = 30,
): Promise<StudioProjectSummary[]> {
  const colPath = `users/${uid}/projects`;
  try {
    const q = query(
      collection(db, colPath),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(maxItems),
    );
    const snap = await getDocs(q);
    const docs = snap.docs.map((d) => ({ id: d.id, data: d.data() }));

    const keysToSign = Array.from(
      new Set(
        docs
          .map((item) => (item.data.thumbKey || item.data.moodboardKey || null) as string | null)
          .filter((k): k is string => Boolean(k)),
      ),
    );

    let signedUrls: Record<string, string> = {};
    if (keysToSign.length > 0) {
      const signRes = await signAssetKeysApi(token, keysToSign);
      if (signRes.ok && signRes.data.urls) {
        signedUrls = signRes.data.urls;
      }
    }

    return docs.map(({ id, data }) => {
      const thumbKey = (data.thumbKey || data.moodboardKey || null) as string | null;
      return {
        id,
        title: String(data.title || 'Untitled invitation'),
        status: String(data.status || 'approved'),
        updatedAt: toIsoString(data.updatedAt),
        formatCount: Number(data.formatCount ?? 0),
        thumbnailUrl: thumbKey ? signedUrls[thumbKey] ?? null : null,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function getProjectByIdFirestore(
  token: string,
  uid: string,
  projectId: string,
): Promise<StudioProjectRecord | null> {
  const docPath = `users/${uid}/projects/${projectId}`;
  try {
    const projectSnap = await getDoc(doc(db, docPath));
    if (!projectSnap.exists()) return null;
    const p = projectSnap.data();

    const [revSnap, assetSnap, msgSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, `${docPath}/revisions`),
          where('ownerId', '==', uid),
          orderBy('revisionNumber', 'asc'),
        ),
      ),
      getDocs(query(collection(db, `${docPath}/assets`), where('ownerId', '==', uid))),
      getDocs(
        query(
          collection(db, `${docPath}/messages`),
          where('ownerId', '==', uid),
          orderBy('createdAt', 'asc'),
          limit(200),
        ),
      ),
    ]);

    const keysToSign = new Set<string>();
    if (typeof p.moodboardKey === 'string' && p.moodboardKey) keysToSign.add(p.moodboardKey);
    if (typeof p.thumbKey === 'string' && p.thumbKey) keysToSign.add(p.thumbKey);
    for (const d of revSnap.docs) {
      const k = d.data().moodboardKey;
      if (typeof k === 'string' && k) keysToSign.add(k);
    }
    for (const d of assetSnap.docs) {
      const k = d.data().imageKey;
      if (typeof k === 'string' && k) keysToSign.add(k);
    }

    let signedUrls: Record<string, string> = {};
    if (keysToSign.size > 0) {
      const signRes = await signAssetKeysApi(token, Array.from(keysToSign));
      if (signRes.ok && signRes.data.urls) {
        signedUrls = signRes.data.urls;
      }
    }

    const moodboardKey = (p.moodboardKey || null) as string | null;
    const thumbKey = (p.thumbKey || null) as string | null;

    const revisions: RevisionEntry[] = revSnap.docs.map((d) => {
      const r = d.data();
      const rk = (r.moodboardKey || null) as string | null;
      return {
        revisionNumber: Number(r.revisionNumber || 1),
        feedback: String(r.feedback || ''),
        updatedPrompt: String(r.updatedPrompt || ''),
        updatedCaption: String(r.updatedCaption || ''),
        moodboardUrl: rk ? signedUrls[rk] ?? null : null,
        moodboardKey: rk,
        seed: Number(r.seed || 0),
        createdAt: toIsoString(r.createdAt),
      };
    });

    const assets: GeneratedAssetItem[] = assetSnap.docs.map((d) => {
      const a = d.data();
      const ak = String(a.imageKey || '');
      return {
        resolutionId: String(a.resolutionId || d.id),
        platform: String(a.platform || ''),
        formatLabel: String(a.formatLabel || ''),
        aspectRatio: (a.aspectRatio || '1:1') as GeneratedAssetItem['aspectRatio'],
        width: Number(a.width || 1080),
        height: Number(a.height || 1080),
        imageUrl: ak ? signedUrls[ak] ?? '' : '',
        imageKey: ak || null,
        seed: Number(a.seed || 0),
        modelUsed: String(a.modelUsed || ''),
        status: 'ready' as const,
      };
    });

    const messages: StoredProjectMessage[] = msgSnap.docs.map((d) => {
      const m = d.data();
      return {
        clientMessageId: String(m.clientMessageId || d.id),
        role: m.role === 'assistant' ? 'assistant' : 'user',
        intent: typeof m.intent === 'string' ? m.intent : null,
        content: String(m.content || ''),
        createdAt: toIsoString(m.createdAt),
      };
    });

    return {
      id: projectId,
      title: String(p.title || 'Untitled invitation'),
      rawPrompt: String(p.rawPrompt || ''),
      selectedPlatforms: Array.isArray(p.selectedPlatforms) ? p.selectedPlatforms.map(String) : [],
      selectedResolutions: Array.isArray(p.selectedResolutions)
        ? p.selectedResolutions.map(String)
        : [],
      clarifications: Array.isArray(p.clarifications) ? p.clarifications : [],
      deSlopedPrompt: String(p.deSlopedPrompt || ''),
      moodboardPrompt: String(p.moodboardPrompt || ''),
      invitationCaption: String(p.invitationCaption || ''),
      designDirectives: p.designDirectives,
      onImageText: p.onImageText,
      moodboardUrl: moodboardKey ? signedUrls[moodboardKey] ?? null : null,
      moodboardKey,
      thumbKey,
      thumbnailUrl: (thumbKey && signedUrls[thumbKey]) || (moodboardKey && signedUrls[moodboardKey]) || null,
      lockedSeed: Number(p.lockedSeed || 0),
      status: String(p.status || 'approved'),
      createdAt: toIsoString(p.createdAt),
      updatedAt: toIsoString(p.updatedAt),
      revisions,
      assets,
      messages,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function saveProjectFirestore(
  token: string,
  uid: string,
  existingProjectId: string | null,
  payload: ProjectUpsertPayload,
): Promise<StudioProjectRecord> {
  const isUpdate = Boolean(existingProjectId);
  const projectId = existingProjectId || generateProjectId();
  const docPath = `users/${uid}/projects/${projectId}`;

  // Load existing metadata/assets/revisions when updating so we preserve immutable createdAt & detect deselected assets
  let existingCreatedAt: unknown = null;
  const existingAssetMap = new Map<string, { createdAt: unknown; imageKey: string | null }>();
  const existingRevisionNums = new Set<number>();
  const removedKeys: string[] = [];

  if (isUpdate) {
    try {
      const [projSnap, assetSnap, revSnap] = await Promise.all([
        getDoc(doc(db, docPath)),
        getDocs(query(collection(db, `${docPath}/assets`), where('ownerId', '==', uid))),
        getDocs(query(collection(db, `${docPath}/revisions`), where('ownerId', '==', uid))),
      ]);
      if (projSnap.exists()) {
        existingCreatedAt = projSnap.data().createdAt;
      }
      const nextResolutionIds = new Set(payload.assets.map((a) => a.resolutionId));
      for (const d of assetSnap.docs) {
        const data = d.data();
        const resId = String(data.resolutionId || d.id);
        const oldKey = typeof data.imageKey === 'string' ? data.imageKey : null;
        existingAssetMap.set(resId, { createdAt: data.createdAt, imageKey: oldKey });
        if (!nextResolutionIds.has(resId) && oldKey) {
          removedKeys.push(oldKey);
        }
      }
      for (const d of revSnap.docs) {
        existingRevisionNums.add(Number(d.data().revisionNumber || 0));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, docPath);
    }
  }

  // Promote tmp/{uid}/... assets to users/{uid}/{projectId}/... in Cloudflare D1 via Worker
  const promoteRes = await promoteProjectAssetsApi(token, {
    projectId,
    moodboardKey: sanitizeOptionalKey(payload.moodboardKey),
    thumbKey: sanitizeOptionalKey(payload.thumbKey),
    revisionMoodboardKeys: payload.revisions.map((r) => ({
      revisionNumber: Math.max(1, Math.round(r.revisionNumber)),
      key: sanitizeOptionalKey(r.moodboardKey),
    })),
    assetKeys: payload.assets.map((a) => ({
      resolutionId: a.resolutionId,
      key: a.imageKey,
    })),
    removedKeys,
  });

  if (!promoteRes.ok) {
    throw new Error(promoteRes.data.error || 'Failed to store project assets.');
  }

  const promotedMoodboardKey = promoteRes.data.moodboardKey ?? sanitizeOptionalKey(payload.moodboardKey);
  const promotedThumbKey = promoteRes.data.thumbKey ?? sanitizeOptionalKey(payload.thumbKey) ?? promotedMoodboardKey;
  const revKeyByNum = new Map<number, string | null>(
    (promoteRes.data.revisionMoodboardKeys ?? []).map((r) => [r.revisionNumber, r.key]),
  );
  const assetKeyByResId = new Map<string, string>(
    (promoteRes.data.assetKeys ?? []).map((a) => [a.resolutionId, a.key]),
  );
  const signedUrls = promoteRes.data.urls ?? {};

  try {
    const batch = writeBatch(db);
    const projectRef = doc(db, docPath);

    const baseProjectData = {
      ownerId: uid,
      title: payload.title.trim().slice(0, 120) || 'Untitled invitation',
      rawPrompt: payload.rawPrompt.trim().slice(0, 4000) || 'Event invitation',
      selectedPlatforms: payload.selectedPlatforms.slice(0, 10).map((s) => String(s).slice(0, 80)),
      selectedResolutions: payload.selectedResolutions.slice(0, 20).map((s) => String(s).slice(0, 80)),
      clarifications: payload.clarifications.slice(0, 10),
      deSlopedPrompt: (payload.deSlopedPrompt || '').slice(0, 4000),
      moodboardPrompt: (payload.moodboardPrompt || '').slice(0, 4000),
      invitationCaption: (payload.invitationCaption || '').slice(0, 4000),
      designDirectives: payload.designDirectives,
      onImageText: payload.onImageText,
      moodboardKey: promotedMoodboardKey,
      thumbKey: promotedThumbKey,
      lockedSeed: Math.round(payload.lockedSeed || 0),
      status: clampStatus(payload.status),
      formatCount: Math.min(30, payload.assets.length),
      createdAt: isUpdate && existingCreatedAt ? existingCreatedAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (isUpdate && existingCreatedAt) {
      batch.update(projectRef, baseProjectData);
    } else {
      batch.set(projectRef, baseProjectData);
    }

    // Upsert active assets in place (preserving createdAt) and delete deselected ones
    const activeResIds = new Set<string>();
    for (const asset of payload.assets.slice(0, 30)) {
      const resId = sanitizeId(asset.resolutionId, 'res').slice(0, 64);
      activeResIds.add(resId);
      const assetRef = doc(db, `${docPath}/assets`, resId);
      const prev = existingAssetMap.get(resId);
      const finalKey = assetKeyByResId.get(asset.resolutionId) ?? asset.imageKey;

      const assetData = {
        ownerId: uid,
        projectId,
        resolutionId: resId,
        platform: asset.platform.slice(0, 64) || 'Platform',
        formatLabel: asset.formatLabel.slice(0, 80) || 'Format',
        aspectRatio: asset.aspectRatio.slice(0, 20) || '1:1',
        width: Math.max(64, Math.min(4096, Math.round(asset.width))),
        height: Math.max(64, Math.min(4096, Math.round(asset.height))),
        imageKey: finalKey.slice(0, 320),
        seed: Math.round(asset.seed || 0),
        modelUsed: (asset.modelUsed || 'Pollinations').slice(0, 120),
        createdAt: prev?.createdAt ? prev.createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (prev?.createdAt) {
        batch.update(assetRef, assetData);
      } else {
        batch.set(assetRef, assetData);
      }
    }

    for (const oldResId of existingAssetMap.keys()) {
      if (!activeResIds.has(oldResId)) {
        batch.delete(doc(db, `${docPath}/assets`, oldResId));
      }
    }

    // Append-only revisions
    for (const rev of payload.revisions.slice(0, 100)) {
      const revNum = Math.max(1, Math.min(1000, Math.round(rev.revisionNumber)));
      if (existingRevisionNums.has(revNum)) continue;
      const revRef = doc(db, `${docPath}/revisions`, `rev_${revNum}`);
      batch.set(revRef, {
        ownerId: uid,
        projectId,
        revisionNumber: revNum,
        feedback: (rev.feedback || 'Revision').slice(0, 2000),
        updatedPrompt: (rev.updatedPrompt || '').slice(0, 4000),
        updatedCaption: (rev.updatedCaption || '').slice(0, 4000),
        moodboardKey: revKeyByNum.get(revNum) ?? sanitizeOptionalKey(rev.moodboardKey),
        seed: Math.round(rev.seed || 0),
        createdAt: serverTimestamp(),
      });
    }

    // Initial messages on creation (idempotent by clientMessageId)
    if (!isUpdate && payload.messages?.length) {
      for (const msg of payload.messages.slice(0, 50)) {
        const msgId = sanitizeId(msg.clientMessageId, 'msg');
        const msgRef = doc(db, `${docPath}/messages`, msgId);
        batch.set(msgRef, {
          ownerId: uid,
          projectId,
          clientMessageId: msgId,
          role: msg.role === 'assistant' ? 'assistant' : 'user',
          intent: msg.intent ? String(msg.intent).slice(0, 64) : null,
          content: (msg.content || '').slice(0, 8000) || ' ',
          createdAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, docPath);
  }

  const nowIso = new Date().toISOString();
  const hydratedRevisions: RevisionEntry[] = payload.revisions.map((r) => {
    const revNum = Math.max(1, Math.round(r.revisionNumber));
    const rk = revKeyByNum.get(revNum) ?? sanitizeOptionalKey(r.moodboardKey);
    return {
      revisionNumber: revNum,
      feedback: r.feedback,
      updatedPrompt: r.updatedPrompt,
      updatedCaption: r.updatedCaption,
      moodboardUrl: rk ? signedUrls[rk] ?? null : null,
      moodboardKey: rk,
      seed: r.seed,
      createdAt: nowIso,
    };
  });

  const hydratedAssets: GeneratedAssetItem[] = payload.assets.map((a) => {
    const ak = assetKeyByResId.get(a.resolutionId) ?? a.imageKey;
    return {
      resolutionId: a.resolutionId,
      platform: a.platform,
      formatLabel: a.formatLabel,
      aspectRatio: a.aspectRatio as GeneratedAssetItem['aspectRatio'],
      width: a.width,
      height: a.height,
      imageUrl: signedUrls[ak] ?? '',
      imageKey: ak,
      seed: a.seed,
      modelUsed: a.modelUsed,
      status: 'ready' as const,
    };
  });

  return {
    id: projectId,
    title: payload.title,
    rawPrompt: payload.rawPrompt,
    selectedPlatforms: payload.selectedPlatforms,
    selectedResolutions: payload.selectedResolutions,
    clarifications: payload.clarifications,
    deSlopedPrompt: payload.deSlopedPrompt,
    moodboardPrompt: payload.moodboardPrompt,
    invitationCaption: payload.invitationCaption,
    designDirectives: payload.designDirectives,
    onImageText: payload.onImageText,
    moodboardUrl: promotedMoodboardKey ? signedUrls[promotedMoodboardKey] ?? null : null,
    moodboardKey: promotedMoodboardKey,
    thumbKey: promotedThumbKey,
    thumbnailUrl:
      (promotedThumbKey && signedUrls[promotedThumbKey]) ||
      (promotedMoodboardKey && signedUrls[promotedMoodboardKey]) ||
      null,
    lockedSeed: payload.lockedSeed,
    status: clampStatus(payload.status),
    createdAt: isUpdate && existingCreatedAt ? toIsoString(existingCreatedAt) : nowIso,
    updatedAt: nowIso,
    revisions: hydratedRevisions,
    assets: hydratedAssets,
    messages: payload.messages ?? [],
  };
}

export async function appendProjectMessagesFirestore(
  uid: string,
  projectId: string,
  messages: StoredProjectMessage[],
): Promise<boolean> {
  if (messages.length === 0) return true;
  const colPath = `users/${uid}/projects/${projectId}/messages`;
  try {
    const existingSnap = await getDocs(
      query(collection(db, colPath), where('ownerId', '==', uid), limit(201)),
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const remainingCapacity = Math.max(0, 200 - existingIds.size);
    if (remainingCapacity === 0) return false;

    const toWrite = messages
      .map((m) => ({ ...m, cleanId: sanitizeId(m.clientMessageId, 'msg') }))
      .filter((m) => !existingIds.has(m.cleanId) && m.content.trim().length > 0)
      .slice(0, remainingCapacity);

    if (toWrite.length === 0) return true;

    const batch = writeBatch(db);
    for (const msg of toWrite) {
      const ref = doc(db, colPath, msg.cleanId);
      batch.set(ref, {
        ownerId: uid,
        projectId,
        clientMessageId: msg.cleanId,
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        intent: msg.intent ? String(msg.intent).slice(0, 64) : null,
        content: msg.content.slice(0, 8000),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, colPath);
  }
}

export async function deleteProjectFirestore(
  token: string,
  uid: string,
  projectId: string,
): Promise<boolean> {
  const docPath = `users/${uid}/projects/${projectId}`;
  try {
    const [revSnap, assetSnap, msgSnap] = await Promise.all([
      getDocs(query(collection(db, `${docPath}/revisions`), where('ownerId', '==', uid))),
      getDocs(query(collection(db, `${docPath}/assets`), where('ownerId', '==', uid))),
      getDocs(query(collection(db, `${docPath}/messages`), where('ownerId', '==', uid))),
    ]);

    const refsToDelete = [
      ...revSnap.docs.map((d) => d.ref),
      ...assetSnap.docs.map((d) => d.ref),
      ...msgSnap.docs.map((d) => d.ref),
      doc(db, docPath),
    ];

    // Commit in chunks of 400 to stay safely below Firestore's 500-op batch limit
    for (let i = 0; i < refsToDelete.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of refsToDelete.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    // Purge binary assets from Cloudflare D1 (best-effort after Firestore delete succeeds)
    await deleteProjectAssetsApi(token, projectId).catch((err) => {
      console.warn('Failed to purge D1 asset prefix for deleted project:', err);
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
