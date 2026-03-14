import CodeMirror from "@uiw/react-codemirror";
import { json } from "@codemirror/lang-json";
import { oneDark } from "@codemirror/theme-one-dark";
import { useUIStore } from "@/store/uiStore";

interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: "json" | "text";
  readOnly?: boolean;
  minHeight?: string;
  placeholder?: string;
}

const extensions = {
  json: [json()],
  text: [],
};

export function CodeEditor({
  value,
  onChange,
  language = "text",
  readOnly = false,
  minHeight = "120px",
  placeholder,
}: CodeEditorProps) {
  const appTheme = useUIStore((s) => s.theme);
  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      extensions={extensions[language]}
      theme={appTheme === "light" ? "light" : oneDark}
      readOnly={readOnly}
      minHeight={minHeight}
      placeholder={placeholder}
      basicSetup={{
        lineNumbers: true,
        foldGutter: false,
        highlightActiveLine: !readOnly,
        autocompletion: !readOnly,
      }}
      style={{ fontSize: 12 }}
    />
  );
}
