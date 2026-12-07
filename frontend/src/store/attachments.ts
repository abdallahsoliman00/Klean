/* The images, text files and documents attached to the message being written. Documents (Word, Excel, PowerPoint,
   PDF, CSV) go to the chat's sandbox: each is uploaded as soon as it is attached, so it is usually there before Send. */
import { api } from '../api';
import { isAbort } from '../api/errors';
import { ApiError } from '../api/errors';
import { DOCUMENT_EXTENSIONS, IMAGE_TYPES, MAX_DOCUMENT_BYTES, MAX_DOCUMENTS_PER_MESSAGE, MAX_FILES_PER_MESSAGE, MAX_IMAGES_PER_MESSAGE, STATUS_TOO_LARGE } from '../config';
import { fileExtension } from '../lib/fileTypes';
import { readTextFile } from '../lib/files';
import { prepareImage } from '../lib/images';
import type { FileInput, ImageInput, Upload } from '../types';
import type { Slice } from './types';

export interface Attachment extends ImageInput {
  id: number;
}

export interface FileAttachment extends FileInput {
  id: number;
}

/** A document in the composer: uploading until `upload` is set. */
export interface DocAttachment {
  id: number;
  name: string;
  size: number;
  mediaType: string;
  upload?: Upload;
  /** Cancels the upload while it runs. */
  abort?: AbortController;
}

/** The toast for a document attached while the sandbox is off. */
export const SANDBOX_OFF_MESSAGE = 'Turn on Run commands in Tools to attach documents.';

export interface AttachmentsSlice {
  attachments: Attachment[];
  attachedFiles: FileAttachment[];
  attachedDocs: DocAttachment[];
  /** How many images are still being read or shrunk. */
  attaching: number;
  /** Attaches these files: images as images, documents as uploads for the sandbox, anything else as text; says why when some can't be. */
  attachFiles(files: Iterable<File>): Promise<void>;
  removeAttachment(id: number): void;
  removeFile(id: number): void;
  /** Removes a document, cancelling its upload if it is still running. */
  removeDoc(id: number): void;
  setAttachments(images: ImageInput[], files?: FileInput[], uploads?: Upload[]): void;
}

let nextId = 1;
const withId = <T>(item: T): T & { id: number } => ({ ...item, id: nextId++ });

const isDocument = (f: File) => DOCUMENT_EXTENSIONS.includes(fileExtension(f.name));

/** Whether any image or document attached to the draft is still on its way. */
export const stillAttaching = (s: Pick<AttachmentsSlice, 'attaching' | 'attachedDocs'>) => s.attaching > 0 || s.attachedDocs.some((d) => !d.upload);

export const createAttachmentsSlice: Slice<AttachmentsSlice> = (set, get) => {
  const patchDoc = (id: number, patch: Partial<DocAttachment> | null) =>
    set((s) => ({ attachedDocs: patch ? s.attachedDocs.map((d) => (d.id === id ? { ...d, ...patch } : d)) : s.attachedDocs.filter((d) => d.id !== id) }));

  /** Shows the chip at once and uploads the document; a failed upload takes its chip away and says why. */
  async function uploadDoc(file: File) {
    const abort = new AbortController();
    const doc: DocAttachment = { id: nextId++, name: file.name, size: file.size, mediaType: file.type, abort };
    set((s) => ({ attachedDocs: [...s.attachedDocs, doc] }));
    try {
      const upload = await api.uploads.create(file, abort.signal);
      patchDoc(doc.id, { upload, name: upload.name, size: upload.size, mediaType: upload.mediaType, abort: undefined });
    } catch (e) {
      patchDoc(doc.id, null);
      if (isAbort(e)) return; // removed on purpose
      const tooLarge = e instanceof ApiError && e.status === STATUS_TOO_LARGE;
      get().toast(tooLarge ? `${file.name} is larger than ${MAX_DOCUMENT_BYTES >> 20} MB.` : `${file.name} couldn’t be attached. ${(e as Error).message}`);
    }
  }

  /** The documents that may be attached: the sandbox must be on, and there's room for so many, none too large. */
  function admitDocs(docs: File[]): File[] {
    if (!docs.length) return docs;
    if (!get().tools.sandbox) {
      get().toast(SANDBOX_OFF_MESSAGE);
      return [];
    }
    const room = MAX_DOCUMENTS_PER_MESSAGE - get().attachedDocs.length;
    if (docs.length > room) {
      get().toast(`A message can carry up to ${MAX_DOCUMENTS_PER_MESSAGE} documents.`);
      docs = docs.slice(0, Math.max(0, room));
    }
    return docs.filter((f) => {
      if (f.size <= MAX_DOCUMENT_BYTES) return true;
      get().toast(`${f.name} is larger than ${MAX_DOCUMENT_BYTES >> 20} MB.`);
      return false;
    });
  }

  return {
    attachments: [],
    attachedFiles: [],
    attachedDocs: [],
    attaching: 0,

    async attachFiles(files) {
      const all = [...files];
      let images = all.filter((f) => IMAGE_TYPES.includes(f.type));
      const docs = admitDocs(all.filter((f) => !IMAGE_TYPES.includes(f.type) && isDocument(f)));
      let texts = all.filter((f) => !IMAGE_TYPES.includes(f.type) && !isDocument(f));
      for (const file of docs) void uploadDoc(file); // all at once: each is its own request
      const room = MAX_IMAGES_PER_MESSAGE - get().attachments.length - get().attaching;
      if (images.length > room) {
        get().toast(`A message can carry up to ${MAX_IMAGES_PER_MESSAGE} images.`);
        images = images.slice(0, Math.max(0, room));
      }
      const fileRoom = MAX_FILES_PER_MESSAGE - get().attachedFiles.length;
      if (texts.length > fileRoom) {
        get().toast(`A message can carry up to ${MAX_FILES_PER_MESSAGE} files.`);
        texts = texts.slice(0, Math.max(0, fileRoom));
      }
      for (const file of texts) {
        const read = await readTextFile(file).catch((e: Error) => void get().toast(e.message));
        if (read) set((s) => ({ attachedFiles: [...s.attachedFiles, withId(read)] }));
      }
      set((s) => ({ attaching: s.attaching + images.length }));
      for (const file of images) {
        // one at a time, so they land in the order they were picked
        const image = await prepareImage(file).catch((e: Error) => void get().toast(e.message));
        set((s) => ({ attaching: s.attaching - 1, attachments: image ? [...s.attachments, withId(image)] : s.attachments }));
      }
    },

    removeAttachment(id) {
      set((s) => ({ attachments: s.attachments.filter((a) => a.id !== id) }));
    },

    removeFile(id) {
      set((s) => ({ attachedFiles: s.attachedFiles.filter((f) => f.id !== id) }));
    },

    removeDoc(id) {
      get().attachedDocs.find((d) => d.id === id)?.abort?.abort();
      patchDoc(id, null);
    },

    setAttachments(images, files = [], uploads = []) {
      set({
        attachments: images.map(withId),
        attachedFiles: files.map(withId),
        attachedDocs: uploads.map((upload) => withId({ name: upload.name, size: upload.size, mediaType: upload.mediaType, upload })),
      });
    },
  };
};
