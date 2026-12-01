import type { AiOperation, AiProviderStatusDto } from "@forma/shared";
import { OpenAiProvider } from "./providers/openai";
import { StabilityProvider } from "./providers/stability";
import { AiProviderError, type AiProvider } from "./types";

export class AiRegistry {
  private providers = new Map<string, AiProvider>();

  register(p: AiProvider): this {
    this.providers.set(p.id, p);
    return this;
  }

  list(): AiProviderStatusDto[] {
    return [...this.providers.values()].map((p) => {
      const s = p.status();
      return { id: p.id, name: p.name, operations: [...p.operations], available: s.available, demo: p.demo, reason: s.reason };
    });
  }

  /**
   * Picks a provider for an operation. An explicit provider id must exist,
   * support the operation and be available. Otherwise the first available
   * real (non-demo) provider wins; demo providers are used only when
   * `allowDemo` is set — never silently.
   */
  resolve(operation: AiOperation, providerId?: string, allowDemo = false): AiProvider {
    if (providerId) {
      const p = this.providers.get(providerId);
      if (!p) throw new AiProviderError(`Unknown AI provider "${providerId}"`, providerId, false);
      if (!p.operations.includes(operation)) throw new AiProviderError(`${p.name} does not support ${operation}`, p.id, false);
      const s = p.status();
      if (!s.available) throw new AiProviderError(s.reason ?? `${p.name} is unavailable`, p.id, false);
      return p;
    }
    const candidates = [...this.providers.values()].filter((p) => p.operations.includes(operation) && p.status().available);
    const real = candidates.find((p) => !p.demo);
    if (real) return real;
    const demo = candidates.find((p) => p.demo);
    if (demo && allowDemo) return demo;
    throw new AiProviderError(
      `No AI provider is configured for ${operation}.` + (demo ? " A labelled demo (non-AI) mode is available." : ""),
      "none",
      false,
    );
  }
}

/** Registry with the network providers configured from server environment variables. */
export function registryFromEnv(env: NodeJS.ProcessEnv = process.env): AiRegistry {
  return new AiRegistry()
    .register(new OpenAiProvider(env.OPENAI_API_KEY || undefined))
    .register(new StabilityProvider(env.STABILITY_API_KEY || undefined));
}
