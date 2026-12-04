// react-native-web's Alert does nothing, so the browser dialog is used instead.
export function confirmAsk(opts: { title: string; message?: string; confirmText: string; cancelText: string; destructive?: boolean }): Promise<boolean> {
  return Promise.resolve(typeof window !== 'undefined' ? window.confirm([opts.title, opts.message].filter(Boolean).join('\n\n')) : false);
}
