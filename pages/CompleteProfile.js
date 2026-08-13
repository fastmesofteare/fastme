import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';

import { supabase } from '../confi/supabase';

/**
 * CompleteProfile – lets a provider set their service location.
 *
 * Saved fields (profiles table):
 *   country, state, local_government_area, lga, address,
 *   latitude, longitude, location_scope ('address' | 'lga')
 */
export default function CompleteProfile({ navigation }) {
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);

  // Form fields
  const [country, setCountry] = useState('');
  const [state, setState] = useState('');
  const [lga, setLga] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState(null);
  const [longitude, setLongitude] = useState(null);
  // true → address mode (500 m radius), false → LGA mode
  const [useAddress, setUseAddress] = useState(true);

  // Load existing profile values on mount
  useEffect(() => {
    loadProfile();
  }, []);

  async function loadProfile() {
    setFetching(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data: profile } = await supabase
        .from('profiles')
        .select('country,state,local_government_area,lga,address,latitude,longitude,location_scope')
        .eq('id', user.id)
        .maybeSingle();

      if (profile) {
        setCountry(profile.country || '');
        setState(profile.state || '');
        const savedLga = profile.lga || profile.local_government_area || '';
        setLga(savedLga);
        setAddress(profile.address || '');
        setLatitude(profile.latitude || null);
        setLongitude(profile.longitude || null);
        setUseAddress(profile.location_scope !== 'lga');
      }
    } catch (err) {
      console.error('CompleteProfile loadProfile error:', err);
    } finally {
      setFetching(false);
    }
  }

  async function detectCurrentLocation() {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Location permission is required to detect your address.');
        return;
      }

      setLoading(true);
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setLatitude(pos.coords.latitude);
      setLongitude(pos.coords.longitude);

      // Reverse-geocode to populate address fields
      const [geo] = await Location.reverseGeocodeAsync({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });

      if (geo) {
        if (!country) setCountry(geo.country || '');
        if (!state) setState(geo.region || geo.subregion || '');
        if (!lga) setLga(geo.city || geo.district || '');
        if (!address) {
          const parts = [geo.streetNumber, geo.street, geo.city].filter(Boolean);
          setAddress(parts.join(', '));
        }
      }

      Alert.alert('Location Detected', 'Your current location has been filled in.');
    } catch (err) {
      console.error('detectCurrentLocation error:', err);
      Alert.alert('Error', 'Could not detect location. Please fill in manually.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSave() {
    if (!country.trim() || !state.trim() || !lga.trim()) {
      Alert.alert('Incomplete', 'Please fill in Country, State, and LGA.');
      return;
    }

    if (useAddress && !address.trim()) {
      Alert.alert('Incomplete', 'Please enter your address or detect your location.');
      return;
    }

    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const normalizedLga = lga.trim().toLowerCase();
      const locationScope = useAddress ? 'address' : 'lga';

      const updates = {
        country: country.trim(),
        state: state.trim(),
        local_government_area: lga.trim(),
        lga: normalizedLga,
        address: address.trim() || null,
        latitude: useAddress ? latitude : null,
        longitude: useAddress ? longitude : null,
        location_scope: locationScope,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', user.id);

      if (error) throw error;

      Alert.alert('Saved', 'Your profile location has been saved.', [
        { text: 'OK', onPress: () => navigation?.goBack() },
      ]);
    } catch (err) {
      console.error('CompleteProfile save error:', err);
      Alert.alert('Error', 'Failed to save profile. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  if (fetching) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" color="#EB4FA3" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation?.goBack()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color="#1F2937" />
          </TouchableOpacity>
          <Text style={styles.title}>Complete Your Profile</Text>
        </View>

        <Text style={styles.subtitle}>
          Set your service location so clients can find you nearby.
        </Text>

        {/* Country */}
        <Text style={styles.label}>Country</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Nigeria"
          value={country}
          onChangeText={setCountry}
        />

        {/* State */}
        <Text style={styles.label}>State</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Lagos"
          value={state}
          onChangeText={setState}
        />

        {/* LGA */}
        <Text style={styles.label}>Local Government Area (LGA)</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Ikeja"
          value={lga}
          onChangeText={setLga}
        />

        {/* Address */}
        <Text style={styles.label}>Street Address (optional)</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. 12 Allen Avenue"
          value={address}
          onChangeText={setAddress}
        />

        {/* Detect location button */}
        <TouchableOpacity style={styles.detectBtn} onPress={detectCurrentLocation} disabled={loading}>
          <Ionicons name="locate-outline" size={18} color="#EB4FA3" />
          <Text style={styles.detectBtnText}>Detect My Location</Text>
        </TouchableOpacity>

        {latitude && longitude ? (
          <Text style={styles.coordsText}>
            📍 {latitude.toFixed(5)}, {longitude.toFixed(5)}
          </Text>
        ) : null}

        {/* Discovery mode toggle */}
        <View style={styles.toggleRow}>
          <View style={styles.toggleLabel}>
            <Text style={styles.toggleTitle}>Discovery Mode</Text>
            <Text style={styles.toggleSub}>
              {useAddress
                ? 'Address – show providers within 500 m of your address'
                : 'LGA – show providers in your Local Government Area'}
            </Text>
          </View>
          <Switch
            value={useAddress}
            onValueChange={setUseAddress}
            trackColor={{ false: '#6B7280', true: '#EB4FA3' }}
            thumbColor="#fff"
          />
        </View>

        {/* Save button */}
        <TouchableOpacity style={styles.saveBtn} onPress={handleSave} disabled={loading}>
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.saveBtnText}>Save Profile</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F9FAFB' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { padding: 20, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  backBtn: { padding: 4, marginRight: 8 },
  title: { fontSize: 20, fontWeight: '700', color: '#1F2937' },
  subtitle: { fontSize: 13, color: '#6B7280', marginBottom: 24 },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 4 },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    color: '#111827',
    marginBottom: 14,
  },
  detectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    marginBottom: 4,
  },
  detectBtnText: { fontSize: 14, color: '#EB4FA3', fontWeight: '600' },
  coordsText: { fontSize: 12, color: '#6B7280', marginBottom: 16 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    padding: 14,
    marginVertical: 16,
  },
  toggleLabel: { flex: 1, marginRight: 12 },
  toggleTitle: { fontSize: 14, fontWeight: '700', color: '#1F2937' },
  toggleSub: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  saveBtn: {
    backgroundColor: '#EB4FA3',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  saveBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
