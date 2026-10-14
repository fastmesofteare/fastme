// screens/SetServiceLocation.js
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Alert, ActivityIndicator, StyleSheet } from 'react-native';
import * as Location from 'expo-location';
import { useLocationStore } from '../store/useLocationStore';
import { reverseGeocodeCoordinates } from '../utils/geoapifyService';

export default function SetServiceLocationScreen({ navigation, route }) {
  const userId = route?.params?.userId;
  const [loading, setLoading] = useState(false);
  const { userLocation, locationAddress, setLocationAddress, setUserLocation, saveLocationToSupabase } = useLocationStore();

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
      // enable provider polling now that the user has a confirmed location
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