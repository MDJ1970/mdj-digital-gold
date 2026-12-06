// Razorpay Standard Checkout inside a WebView, so it works in Expo Go and store builds alike.
// The signature is verified on the server, which also re-reads the payment from Razorpay.
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { payments, errMsg } from '../lib/supabase';
import { C } from '../lib/theme';
import { ErrorText } from '../lib/ui';

export default function Checkout() {
  const router = useRouter();
  const { data } = useLocalSearchParams<{ data: string }>();
  const o = JSON.parse(data ?? '{}');
  const [err, setErr] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const opts = {
    key: o.razorpay_key_id, order_id: o.razorpay_order_id, amount: o.amount_paise, currency: 'INR',
    name: 'MDJ Digital Gold', description: `${o.grams} g 24K gold · ${o.order_no}`,
    prefill: o.prefill, theme: { color: C.maroon },
  };
  const html = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script></head><body style="background:${C.cream}">
<script>
  const post = (m) => window.ReactNativeWebView.postMessage(JSON.stringify(m));
  const opts = ${JSON.stringify(opts)};
  opts.handler = (r) => post({ type: 'success', r });
  opts.modal = { ondismiss: () => post({ type: 'dismiss' }) };
  const rzp = new Razorpay(opts);
  rzp.on('payment.failed', (e) => post({ type: 'failed', e: e.error && e.error.description }));
  rzp.open();
</script></body></html>`;

  const onMessage = async (ev: any) => {
    const m = JSON.parse(ev.nativeEvent.data);
    if (m.type === 'success') {
      setVerifying(true);
      try {
        await payments({ action: 'verify', order_id: o.order_id, ...m.r });
      } catch (e) { setErr(errMsg(e)); }
      router.replace({ pathname: '/order/[id]', params: { id: o.order_id } });
    } else if (m.type === 'dismiss') {
      router.replace({ pathname: '/order/[id]', params: { id: o.order_id } });
    } else if (m.type === 'failed') {
      setErr(m.e ?? 'Payment failed. You can try again.');
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <ErrorText text={err} />
      {verifying ? <ActivityIndicator style={{ marginTop: 40 }} color={C.maroon} /> :
        <WebView originWhitelist={['*']} source={{ html }} onMessage={onMessage} javaScriptEnabled />}
    </View>
  );
}
