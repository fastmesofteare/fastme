// screens/SetServiceLocation.js
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Alert, ActivityIndicator, StyleSheet } from 'react-native';
import * as Location from 'expo-location';
import { useLocationStore } from '../store/useLocationStore';
import { ProviderService } from '../services/ProviderService';
import { reverseGeocodeCoordinates } from '../utils/geoapifyService';
import { savePendingAddress, getPendingAddress, clearPendingAddress } from '../utils/pendingLocationCache';

// This screen is the ONLY place location fetching happens on purpose —
// it's 100% user-triggered (button press), never automatic. Nothing here
// runs on app launch, login, or Home mount.
export default function SetServiceLocationScreen({ navigation, route }) {
  const userId = route?.params?.userId;
  const [loading, setLoading] = useState(false);
  const { userLocation, locationAddress, setLocationAddress, setUserLocation, saveLocationToSupabase } = useLocationStore();

  // Restore an address the user picked but never confirmed, as long as
  // it's less than 24h old. If it's expired, getPendingAddress() has
  // already cleared it and this is a no-op — the screen just falls back
  // to "No address selected yet" as before.
  useEffect(() => {
    if (userLocation?.lat && userLocation?.lng) return; // already have a fresher pick this session

    (async () => {
      const pending = await getPendingAddress();
      if (pending?.lat && pending?.lng) {
        setUserLocation({ lat: pending.lat, lng: pending.lng });
        setLocationAddress(pending.address || locationAddress);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function useMyLocation() {
    if (!userId) {
      Alert.alert('Missing user', 'Unable to set location - missing user ID');
      return;
    }
    setLoading(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission required', 'Location permission is required to use this feature.');
        setLoading(false);
        return;
      }

      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, timeout: 10000 });
      const { latitude: lat, longitude: lng } = pos.coords;

      const address = await reverseGeocodeCoordinates(lat, lng) || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

      // update store
      setUserLocation({ lat, lng });
      setLocationAddress(address);

      // Not confirmed/saved yet — stash it for up to 24h so it survives
      // the user closing the app before pressing "Confirm Location".
      savePendingAddress({ lat, lng, address });

    } catch (err) {
      console.warn('useMyLocation error', err);
      Alert.alert('Location Error', 'Could not obtain location. Try again.');
    } finally {
      setLoading(false);
    }
  }

  async function confirmAndSave() {
    if (!userLocation?.lat || !userLocation?.lng) {
      Alert.alert('Select location', 'Please pick a location first (Use My Current Location or Choose on Map).');
      return;
    }

    setLoading(true);
    try {
      await saveLocationToSupabase(userId, userLocation.lat, userLocation.lng, locationAddress || '');
      // Now that it's confirmed and saved, there's nothing left to
      // "recover" — drop the 24h pending copy.
      await clearPendingAddress();
     
      await ProviderService.start(userId, userLocation);
      Alert.alert('Saved', 'Location saved successfully.');
      navigation.replace('Home'); // or navigate to appropriate screen
    } catch (err) {
      console.error('Save location failed', err);
      Alert.alert('Error', 'Failed to save location. Try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Set Your Service Location</Text>
      <Text style={styles.subtitle}>
        This is the address customers will use to find you. You can change it later from your profile.
      </Text>

      <TouchableOpacity style={styles.btn} onPress={useMyLocation} disabled={loading}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Use My Current Location</Text>}
      </TouchableOpacity>

      <TouchableOpacity style={[styles.btn, styles.altBtn]} onPress={() => {
        // TODO: open a Map picker screen that returns lat/lng + address
        navigation.navigate('MapPicker', { returnTo: 'SetServiceLocation', userId });
      }}>
        <Text style={[styles.btnText, styles.altText]}>Choose Location on Map</Text>
      </TouchableOpacity>

      <View style={styles.addressBox}>
        <Text style={{ fontWeight: '700', marginBottom: 6 }}>Selected address</Text>
        <Text style={{ color: '#444' }}>{locationAddress || 'No address selected yet'}</Text>
      </View>

      <TouchableOpacity style={[styles.btn, { marginTop: 12 }]} onPress={confirmAndSave} disabled={loading || !userLocation?.lat}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Confirm Location</Text>}
      </TouchableOpacity>

      <TouchableOpacity style={[styles.link]} onPress={() => navigation.replace('Home')}>
        <Text style={{ color: '#777' }}>Skip for now</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, backgroundColor: '#fff', justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '800', marginBottom: 8 },
  subtitle: { color: '#666', marginBottom: 18 },
  btn: { backgroundColor: '#e546b3', paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginBottom: 12 },
  btnText: { color: '#fff', fontWeight: '700' },
  altBtn: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#E2E8F0' },
  altText: { color: '#e546b3' },
  addressBox: { marginTop: 16, padding: 12, backgroundColor: '#F8FAFC', borderRadius: 8 },
  link: { marginTop: 16, alignItems: 'center' },
});