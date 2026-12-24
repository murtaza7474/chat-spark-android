// Must be first: React Native (Hermes) has no global crypto.getRandomValues,
// which @noble/hashes randomBytes() needs for keys, IVs and salts.
// Without this, Create account fails with
// "crypto.getRandomValues must be defined".
import 'react-native-get-random-values';
import { registerRootComponent } from 'expo';
import App from './App';
// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
