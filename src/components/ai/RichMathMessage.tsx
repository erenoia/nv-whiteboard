import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { PlusCircle } from 'lucide-react';
import { normalizeLatexDelimiters } from '../../utils/mathFormat';

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function getHastText(node: HastNode): string {
  if (typeof node.value === 'string') return node.value;
  if (!Array.isArray(node.children)) return '';
  return node.children.map(getHastText).join('');
}

function rehypeWrapDisplayMath() {
  return (tree: HastNode) => {
    const walk = (parent: HastNode) => {
      if (!Array.isArray(parent.children)) return;
      for (let i = 0; i < parent.children.length; i++) {
        const child = parent.children[i];
        if (!child || child.type !== 'element') {
          if (child) walk(child);
          continue;
        }
        const classes = Array.isArray(child.properties?.className)
          ? (child.properties.className as unknown[])
          : [];
        const isMathDisplay = classes.includes('math-display');
        const isMathCodeBlock =
          child.tagName === 'pre' &&
          Array.isArray(child.children) &&
          child.children[0]?.tagName === 'code' &&
          Array.isArray(child.children[0]?.properties?.className) &&
          (child.children[0].properties.className as unknown[]).includes('language-math');

        if (isMathDisplay || isMathCodeBlock) {
          const rawLatex = getHastText(child).trim();
          if (rawLatex) {
            parent.children[i] = {
              type: 'element',
              tagName: 'div',
              properties: { 'data-nvn-display-latex': rawLatex },
              children: [child],
            };
            continue;
          }
        }
        walk(child);
      }
    };
    walk(tree);
  };
}

export interface RichMathMessageProps {
  text: string;
  darkMode: boolean;
  insertFormulaLabel: string;
  onInsertFormula: (latex: string) => void;
}

export default function RichMathMessage({
  text,
  darkMode,
  insertFormulaLabel,
  onInsertFormula,
}: RichMathMessageProps) {
  const normalized = useMemo(() => normalizeLatexDelimiters(text), [text]);

  return (
    <div
      dir="auto"
      className="nvn-ai-markdown caret-transparent select-text text-xs leading-relaxed break-words"
    >
      <ReactMarkdown
        remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkMath]}
        rehypePlugins={[
          rehypeWrapDisplayMath as never,
          [rehypeKatex, { strict: 'ignore', throwOnError: false }],
        ]}
        components={{
          div({ children, ...props }) {
            const latex = (props as Record<string, unknown>)['data-nvn-display-latex'];
            if (typeof latex === 'string' && latex.trim()) {
              return (
                <div
                  className={`my-2 rounded-xl border px-2.5 py-2 ${
                    darkMode
                      ? 'border-white/10 bg-white/[0.04]'
                      : 'border-black/8 bg-black/[0.025]'
                  }`}
                >
                  <div dir="ltr" className="overflow-x-auto py-0.5">
                    {children}
                  </div>
                  <div className="mt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onInsertFormula(latex)}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors ${
                        darkMode
                          ? 'bg-blue-500/20 text-blue-300 hover:bg-blue-500/30'
                          : 'bg-blue-50 text-blue-600 hover:bg-blue-100'
                      }`}
                    >
                      <PlusCircle className="h-2.5 w-2.5" />
                      <span>{insertFormulaLabel}</span>
                    </button>
                  </div>
                </div>
              );
            }
            return <div {...props}>{children}</div>;
          },
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
