export type Category = string
export type DocRecord = {
  id: string; name: string; type: string; size: number; category: Category; tags: string[];
  text: string; addedAt: number; modifiedAt: number; pageCount?: number; checksum?: string;
  blob: Blob;
}
export type StoredDoc = Omit<DocRecord, 'blob'> & { blob: Blob }
