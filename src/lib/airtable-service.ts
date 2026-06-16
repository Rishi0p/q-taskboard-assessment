import Airtable from "airtable";
import { airtable as mockAirtable } from "./airtable-mock";
import { ApiTask } from "@/types";

// Helper for delays
const delay = (ms: number) => new Promise((res) => setTimeout(res, ms));

export class AirtableExportService {
  private useMock: boolean;
  private base: Airtable.Base | null = null;
  private tableName: string = "";

  constructor() {
    this.useMock = process.env.NODE_ENV === "test";
    if (!this.useMock) {
      if (
        !process.env.AIRTABLE_API_KEY ||
        !process.env.AIRTABLE_BASE_ID ||
        !process.env.AIRTABLE_TABLE_NAME
      ) {
        console.warn("Airtable environment variables are missing. Export will fail.");
      } else {
        this.base = new Airtable({ apiKey: process.env.AIRTABLE_API_KEY }).base(
          process.env.AIRTABLE_BASE_ID
        );
        this.tableName = process.env.AIRTABLE_TABLE_NAME;
      }
    }
  }

  /**
   * Main export method: guarantees idempotency.
   * Fetches all existing records to map Task ID -> Airtable Record ID.
   * Then chunks creates and updates gracefully handling transient errors.
   */
  async exportTasks(tasks: ApiTask[]) {
    let existingRecords: { id: string; fields: any }[] = [];
    try {
      existingRecords = await this.withRetry(() => this.fetchAllRecords());
    } catch (err: any) {
      return { successful: 0, failed: tasks.length, errors: [`Failed to fetch existing records: ${err.message}`] };
    }

    // Map our DB task ID to Airtable's internal record ID
    const taskToRecordId = new Map<string, string>();
    for (const rec of existingRecords) {
      const taskId = String(rec.fields["Task ID"] ?? "");
      if (taskId) {
        taskToRecordId.set(taskId, rec.id);
      }
    }

    const creates: { fields: any; originalId: string }[] = [];
    const updates: { id: string; fields: any; originalId: string }[] = [];

    for (const task of tasks) {
      const fields = {
        "Task ID": task.id,
        Title: task.title,
        Description: task.description ?? "",
        Status: task.status,
        "Project ID": task.projectId,
      };

      const existingRecordId = taskToRecordId.get(task.id);
      if (existingRecordId) {
        updates.push({ id: existingRecordId, fields, originalId: task.id });
      } else {
        creates.push({ fields, originalId: task.id });
      }
    }

    let successCount = 0;
    let failCount = 0;
    const errors: string[] = [];

    // Process creates in chunks
    const createChunks = this.chunkArray(creates, 10);
    for (const chunk of createChunks) {
      try {
        const result = await this.withRetry(() => this.batchCreate(chunk));
        successCount += result.success;
        failCount += result.fail;
        errors.push(...result.errors);
      } catch (err: any) {
        failCount += chunk.length;
        errors.push(`Chunk create failed after retries: ${err.message}`);
      }
    }

    // Process updates in chunks
    const updateChunks = this.chunkArray(updates, 10);
    for (const chunk of updateChunks) {
      try {
        const result = await this.withRetry(() => this.batchUpdate(chunk));
        successCount += result.success;
        failCount += result.fail;
        errors.push(...result.errors);
      } catch (err: any) {
        failCount += chunk.length;
        errors.push(`Chunk update failed after retries: ${err.message}`);
      }
    }

    return { successful: successCount, failed: failCount, errors };
  }

  // ── Airtable Operations (Wraps both Real and Mock) ──────────────────────

  private async fetchAllRecords() {
    if (this.useMock) {
      const list = await mockAirtable.list();
      return list;
    }
    
    if (!this.base) return [];

    const records: { id: string; fields: any }[] = [];
    try {
      await this.base(this.tableName).select().eachPage((pageRecords, fetchNextPage) => {
        records.push(...pageRecords.map(r => ({ id: r.id, fields: r.fields })));
        fetchNextPage();
      });
    } catch (err: any) {
      throw new Error(`Failed to fetch from Airtable: ${err.message}`);
    }
    return records;
  }

  private async batchCreate(chunk: { fields: any; originalId: string }[]) {
    if (this.useMock) {
      let success = 0, fail = 0;
      const errors: string[] = [];
      for (const item of chunk) {
        try {
          await mockAirtable.create({ id: item.originalId, fields: item.fields });
          success++;
        } catch (err: any) {
          if (this.isTransientMockError(err)) throw err; // propagate to trigger retry
          fail++;
          errors.push(`Create failed for ${item.originalId}: ${err.message}`);
        }
      }
      return { success, fail, errors };
    }

    if (!this.base) return { success: 0, fail: chunk.length, errors: ["Missing Airtable config"] };

    try {
      await this.base(this.tableName).create(chunk.map(c => ({ fields: c.fields })));
      return { success: chunk.length, fail: 0, errors: [] };
    } catch (err: any) {
      if (this.isTransientRealError(err)) throw err; // propagate to trigger retry
      // Permanent failure
      return { success: 0, fail: chunk.length, errors: [`Batch create failed: ${err.message}`] };
    }
  }

  private async batchUpdate(chunk: { id: string; fields: any; originalId: string }[]) {
    if (this.useMock) {
      let success = 0, fail = 0;
      const errors: string[] = [];
      for (const item of chunk) {
        try {
          // Note: mock expects originalId (Task ID) because our mock `create` used originalId as the record ID
          await mockAirtable.update(item.id, item.fields);
          success++;
        } catch (err: any) {
          if (this.isTransientMockError(err)) throw err;
          fail++;
          errors.push(`Update failed for ${item.originalId}: ${err.message}`);
        }
      }
      return { success, fail, errors };
    }

    if (!this.base) return { success: 0, fail: chunk.length, errors: ["Missing Airtable config"] };

    try {
      await this.base(this.tableName).update(chunk.map(c => ({ id: c.id, fields: c.fields })));
      return { success: chunk.length, fail: 0, errors: [] };
    } catch (err: any) {
      if (this.isTransientRealError(err)) throw err;
      return { success: 0, fail: chunk.length, errors: [`Batch update failed: ${err.message}`] };
    }
  }

  // ── Retry Logic ─────────────────────────────────────────────────────────

  private async withRetry<T>(
    operation: () => Promise<T>,
    maxRetries = 3,
    baseDelayMs = 1000
  ): Promise<T> {
    const delayMs = this.useMock ? 10 : baseDelayMs;
    let attempt = 0;
    while (attempt <= maxRetries) {
      try {
        return await operation();
      } catch (err: any) {
        attempt++;
        if (attempt > maxRetries) {
          throw err;
        }
        await delay(delayMs * Math.pow(2, attempt - 1));
      }
    }
    throw new Error("Unreachable");
  }

  private isTransientMockError(err: any): boolean {
    return err.name === "AirtableError" && (err.type === "rate-limit" || err.type === "network");
  }

  private isTransientRealError(err: any): boolean {
    const status = err.statusCode || err.status;
    return status === 429 || status >= 500 || err.code === "ETIMEDOUT" || err.code === "ECONNRESET";
  }

  private chunkArray<T>(arr: T[], size: number): T[][] {
    const chunks = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  }
}
