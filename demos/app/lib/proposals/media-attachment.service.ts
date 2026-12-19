import { MediaAttachment } from '@/components/proposals/media-attachment-manager';

// Real client for the proposal attachments API. Uploads only work on a
// saved proposal — the server enforces access, type, and size limits.
class MediaAttachmentService {
  private static instance: MediaAttachmentService;

  public static getInstance(): MediaAttachmentService {
    if (!MediaAttachmentService.instance) {
      MediaAttachmentService.instance = new MediaAttachmentService();
    }
    return MediaAttachmentService.instance;
  }

  private async errorMessage(res: Response, fallback: string): Promise<Error> {
    const text = await res.text().catch(() => '');
    return new Error(text || fallback);
  }

  public async uploadFile(file: File, proposalId: string): Promise<MediaAttachment> {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(`/api/proposals/${proposalId}/attachments`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) throw await this.errorMessage(res, 'Failed to upload file.');
    return res.json();
  }

  public async removeFile(proposalId: string, attachmentId: string): Promise<void> {
    const res = await fetch(`/api/proposals/${proposalId}/attachments/${attachmentId}`, {
      method: 'DELETE',
    });
    if (!res.ok && res.status !== 204) throw await this.errorMessage(res, 'Failed to remove file.');
  }

  public async getAttachments(proposalId: string): Promise<MediaAttachment[]> {
    const res = await fetch(`/api/proposals/${proposalId}/attachments`);
    if (!res.ok) return [];
    return res.json();
  }
}

export const mediaAttachmentService = MediaAttachmentService.getInstance();
