import { useRef } from "react";

export default function CafePhotosPicker({ photos, addFiles, clear, compact = false }) {
  const inputRef = useRef(null);
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "center" }}>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current.click()}
        className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold glass-chip hover:bg-orange-500/20 hover:border-orange-500/40 text-cloud transition-all cursor-pointer shadow-sm hover:scale-[1.02] active:scale-[0.98]"
        style={{
          background: "rgba(255, 255, 255, 0.08)",
          border: "1px solid rgba(251, 146, 60, 0.35)",
          color: "#fed7aa",
          padding: "6px 14px",
          borderRadius: "999px",
          fontSize: "12px",
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        <span>{compact ? 'Add photos' : 'Add photos for the cafe walls'}</span>
      </button>
      {photos.length > 0 && (
        <>
          <span style={{ fontSize: "12px", color: "#fed7aa", fontWeight: 600 }}>
            {photos.length} / 6 selected
          </span>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
            {photos.map((u, idx) => (
              <img
                key={u || idx}
                src={u}
                alt=""
                style={{ width: 36, height: 36, objectFit: "cover", borderRadius: 6, border: "1px solid rgba(251, 146, 60, 0.4)" }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={clear}
            style={{
              background: "rgba(239, 68, 68, 0.15)",
              border: "1px solid rgba(239, 68, 68, 0.35)",
              color: "#fca5a5",
              padding: "4px 10px",
              borderRadius: "999px",
              fontSize: "11px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Clear
          </button>
        </>
      )}
    </div>
  );
}
