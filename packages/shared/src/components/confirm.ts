import { Alert } from 'react-native';

/** Cross-platform confirmation dialog. Resolves true when the user confirms. */
export function confirmAsk(opts: { title: string; message?: string; confirmText: string; cancelText: string; destructive?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(opts.title, opts.message, [
      { text: opts.cancelText, style: 'cancel', onPress: () => resolve(false) },
      { text: opts.confirmText, style: opts.destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}
