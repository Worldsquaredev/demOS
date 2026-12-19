import 'react-native-get-random-values';
import { TextEncoder, TextDecoder } from 'text-encoding';
// Hermes lacks TextEncoder/TextDecoder; multiformats (CID hashing) needs them.
if (!globalThis.TextEncoder) globalThis.TextEncoder = TextEncoder;
if (!globalThis.TextDecoder) globalThis.TextDecoder = TextDecoder;
import { registerRootComponent } from 'expo';
import App from './src/App';

registerRootComponent(App);
