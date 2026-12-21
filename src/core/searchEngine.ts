import type { SearchOptions, SearchResult } from './types';

/**
 * 完整编辑通道搜索客户端：单例 Web Worker；文本版本变化时才把全文发给 Worker。
 * Worker 内缓存最新全文与行起点，避免每次输入重复传输。
 */
class SearchEngine {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { resolve: (r: SearchResult) => void; reject: (e: any) => void }>();
  private sentVersion = -1;

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('../workers/searchWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg || msg.type !== 'result') return;
      const p = this.pending.get(msg.id);
      if (p) {
        this.pending.delete(msg.id);
        p.resolve(msg.result as SearchResult);
      }
    };
    w.onerror = (err) => {
      for (const p of this.pending.values()) {
        p.resolve({ ok: false, error: '查找线程异常：' + (err.message || '未知错误'), matches: [], totalFound: 0, truncated: false, elapsedMs: 0 });
      }
      this.pending.clear();
      this.sentVersion = -1;
      try { w.terminate(); } catch { /* ignore */ }
      this.worker = null;
    };
    this.worker = w;
    return w;
  }

  /** 文档版本变化后调用：下一次搜索会重新发送全文；已经发出的旧结果由 App 按 requestId 丢弃。 */
  invalidate(): void {
    this.sentVersion = -1;
  }

  search(text: string, version: number, query: string, options: SearchOptions, limit: number): Promise<SearchResult> {
    if (!query) return Promise.resolve({ ok: true, matches: [], totalFound: 0, truncated: false, elapsedMs: 0 });
    const w = this.ensureWorker();
    const id = ++this.seq;
    const sendText = this.sentVersion !== version;
    if (sendText) this.sentVersion = version;
    return new Promise<SearchResult>((resolve) => {
      this.pending.set(id, { resolve, reject: () => resolve({ ok: false, error: '查找已取消', matches: [], totalFound: 0, truncated: false, elapsedMs: 0 }) });
      const req: any = { type: 'search', id, version, query, options, limit };
      if (sendText) req.text = text;
      w.postMessage(req);
    });
  }
}

export const searchEngine = new SearchEngine();