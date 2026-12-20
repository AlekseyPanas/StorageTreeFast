import type { EmbeddingModel } from "../../search/embeddingModel.ts";

export interface OllamaEmbeddingOptions {
  baseUrl: string;
  model: string;
  /**
   * Instruction prefixes. EmbeddingGemma is trained with these task prompts and
   * retrieves noticeably better with them; other models can use empty strings.
   */
  queryPrefix: string;
  documentPrefix: string;
}

export const EMBEDDING_GEMMA_PREFIXES = {
  queryPrefix: "task: search result | query: ",
  documentPrefix: "title: none | text: ",
};

/** Embedding model served by a local Ollama instance (POST /api/embed). */
export class OllamaEmbeddingModel implements EmbeddingModel {
  readonly modelId: string;
  private readonly options: OllamaEmbeddingOptions;

  constructor(options: OllamaEmbeddingOptions) {
    this.options = options;
    this.modelId = `ollama:${options.model}`;
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    return this.embed(texts.map((text) => this.options.documentPrefix + text));
  }

  async embedQuery(text: string): Promise<number[]> {
    const [vector] = await this.embed([this.options.queryPrefix + text]);
    if (!vector) throw new Error("Ollama returned no embedding");
    return vector;
  }

  async isAvailable(): Promise<boolean> {
    try {
      const response = await fetch(`${this.options.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) return false;
      const body = (await response.json()) as { models?: { name: string }[] };
      return (body.models ?? []).some(
        (model) => model.name.split(":")[0] === this.options.model.split(":")[0],
      );
    } catch {
      return false;
    }
  }

  private async embed(inputs: string[]): Promise<number[][]> {
    const response = await fetch(`${this.options.baseUrl}/api/embed`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: this.options.model, input: inputs }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok)
      throw new Error(`Ollama embed failed: ${response.status} ${await response.text()}`);

    const body = (await response.json()) as { embeddings: number[][] };
    return body.embeddings;
  }
}
