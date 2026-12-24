import "@testing-library/jest-dom/vitest";
import { createTranslator, DEFAULT_LOCALE } from "@/lib/i18n";
import { registerFallbackTranslator } from "@/lib/i18n-core";

registerFallbackTranslator(createTranslator(DEFAULT_LOCALE), createTranslator);
