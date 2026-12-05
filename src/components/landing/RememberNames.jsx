export default function RememberNames({ checked, onChange }) {
  return (
    <label className="flex items-center gap-2.5 min-h-11 px-2 text-sm text-cloud/80 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-4 shrink-0 accent-pink" />
      Remember names on this device
    </label>
  );
}
