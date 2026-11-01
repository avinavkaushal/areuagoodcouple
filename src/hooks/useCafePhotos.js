import { useState, useEffect, useRef, useCallback } from "react";

const MAX = 6;

export function useCafePhotos() {
  const [photos, setPhotos] = useState([]);
  const urlsRef = useRef([]);

  const revokeAll = useCallback(() => {
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current = [];
  }, []);

  const addFiles = useCallback((fileList) => {
    const files = Array.from(fileList || [])
      .filter((f) => f.type.startsWith("image/"))
      .slice(0, MAX);
    revokeAll();
    const urls = files.map((f) => URL.createObjectURL(f));
    urlsRef.current = urls;
    setPhotos(urls);
  }, [revokeAll]);

  const clear = useCallback(() => {
    revokeAll();
    setPhotos([]);
  }, [revokeAll]);

  useEffect(() => revokeAll, [revokeAll]);

  return { photos, addFiles, clear };
}
