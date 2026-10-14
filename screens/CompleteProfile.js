import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Modal,
  FlatList,
  TextInput,
  SafeAreaView,
  Keyboard,
  Platform,
  StatusBar,
  KeyboardAvoidingView,
} from 'react-native';
import { Country, State } from 'country-state-city';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../confi/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { requestAndFetchLocation } from '../utils/ensureLocation';
import {
  fetchAutocompleteSuggestions,
  formatAutocompleteResult,
} from '../utils/geoapifyService';
import { useTheme } from '../context/ThemeContext';

function normalizeLgaForSearch(text) {
  if (!text) return '';
  return text
    .toLowerCase()
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatLgaForDisplay(text) {
  if (!text) return '';
  const parts = String(text)
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase());
  return parts.join('/');
}

export default function CompleteProfileScreen({ navigation, route }) {
  const currentUser = useAuthStore((s) => s.currentUser);
  const currentUserProfile = useAuthStore((s) => s.currentUserProfile);
  const setCurrentUserProfile = useAuthStore((s) => s.setCurrentUserProfile);
  const setProfilePopupShown = useAuthStore((s) => s.setProfilePopupShown);
  // Guards against re-applying (or clobbering a manual edit with) the
  // location Home already fetched — see the effect below.
  const appliedPrefetchedLocationRef = useRef(false);

  const { colors, isDark } = useTheme();

  const countries = useMemo(() => Country.getAllCountries(), []);
  const TOP_OFFSET = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 6 : 0;

  const [countryCode, setCountryCode] = useState('');
  const [countryName, setCountryName] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [stateName, setStateName] = useState('');
  const [states, setStates] = useState([]);

  const [lgaInput, setLgaInput] = useState('');
  const [lgaSuggestions, setLgaSuggestions] = useState([]);
  const [loadingLgaSuggestions, setLoadingLgaSuggestions] = useState(false);
  const [showLgaSuggestions, setShowLgaSuggestions] = useState(false);
  const lgaDebounceRef = useRef(null);

  const [addressInput, setAddressInput] = useState('');
  const [addressLat, setAddressLat] = useState(null);
  const [addressLng, setAddressLng] = useState(null);
  const [addressSuggestions, setAddressSuggestions] = useState([]);
  const [loadingAddressSuggestions, setLoadingAddressSuggestions] = useState(false);
  const [showAddressSuggestions, setShowAddressSuggestions] = useState(false);
  const addressDebounceRef = useRef(null);

  const [isEditingMeta, setIsEditingMeta] = useState(true);
  const [saving, setSaving] = useState(false);

  // country/state selection modals
  const [showCountryModal, setShowCountryModal] = useState(false);
  const [showStateModal, setShowStateModal] = useState(false);

  const hasSavedMeta =
    !!(currentUserProfile?.country &&
      currentUserProfile?.state &&
      (currentUserProfile?.local_government_area || currentUserProfile?.lga));

  const hasSavedAddress =
    !!(currentUserProfile?.address &&
      currentUserProfile?.latitude != null &&
      currentUserProfile?.longitude != null);

  useEffect(() => {
    // If there's no profile in the store yet, fetch authoritative profile from Supabase
    // so the form always shows saved values when the user opens this screen.
    let mounted = true;
    async function fetchProfileOnce() {
      if (!currentUser?.id) return;
      if (currentUserProfile) return;

      try {
        const { data: me, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', currentUser.id)
          .maybeSingle();

        if (!mounted) return;
        if (error) {
          console.warn('Failed to fetch profile on mount', error);
          return;
        }
        if (me) {
          setCurrentUserProfile(me);
        }
      } catch (err) {
        console.warn('fetchProfileOnce error', err);
      }
    }

    fetchProfileOnce();
    return () => {
      mounted = false;
    };
  }, [currentUser?.id, currentUserProfile, setCurrentUserProfile]);

  useEffect(() => {
    if (!currentUserProfile) return;

    if (currentUserProfile.country) {
      setCountryName(currentUserProfile.country);
      const c = countries.find(
        (x) =>
          x.name === currentUserProfile.country ||
          x.isoCode === currentUserProfile.country_code
      );
      if (c) setCountryCode(c.isoCode);
      else if (currentUserProfile.country_code) setCountryCode(currentUserProfile.country_code);
    }

    if (currentUserProfile.state) {
      setStateName(currentUserProfile.state);
      setStateCode(currentUserProfile.state_code || '');
    }

    const savedLga =
      currentUserProfile.local_government_area ||
      currentUserProfile.lga ||
      currentUserProfile.city ||
      '';
    setLgaInput(savedLga ? formatLgaForDisplay(savedLga) : '');

    if (currentUserProfile.address) setAddressInput(currentUserProfile.address);
    if (currentUserProfile.latitude != null) setAddressLat(Number(currentUserProfile.latitude));
    if (currentUserProfile.longitude != null) setAddressLng(Number(currentUserProfile.longitude));

    setIsEditingMeta(!(hasSavedMeta && hasSavedAddress));
  }, [currentUserProfile, countries, hasSavedMeta, hasSavedAddress]);

  // Apply prefetched location from Home once (only when profile has no saved address)
  useEffect(() => {
    if (appliedPrefetchedLocationRef.current) return;
    if (hasSavedAddress) {
      appliedPrefetchedLocationRef.current = true;
      return;
    }

    const prefetched = route?.params?.prefetchedLocation;
    if (!prefetched || prefetched.lat == null || prefetched.lng == null) return;

    appliedPrefetchedLocationRef.current = true;
    setAddressLat(Number(prefetched.lat));
    setAddressLng(Number(prefetched.lng));
    setAddressInput(prefetched.address || '');
    setShowAddressSuggestions(false);
  }, [route?.params?.prefetchedLocation, hasSavedAddress]);

  useEffect(() => {
    if (!countryCode) {
      setStates([]);
      return;
    }

    const arr = State.getStatesOfCountry(countryCode) || [];
    setStates(arr);

    if (stateName && !stateCode) {
      const found = arr.find(
        (s) => s.name.toLowerCase() === stateName.toLowerCase()
      );

      if (found) {
        setStateCode(found.isoCode);
      }
    }
  }, [countryCode]);

  useEffect(() => {
    if (!isEditingMeta) return;
    if (!countryCode || !stateCode) {
      setLgaSuggestions([]);
      setShowLgaSuggestions(false);
      return;
    }

    const qNorm = normalizeLgaForSearch(lgaInput || '');
    if (!qNorm) {
      setLgaSuggestions([]);
      setShowLgaSuggestions(false);
      return;
    }

    if (lgaDebounceRef.current) clearTimeout(lgaDebounceRef.current);
    lgaDebounceRef.current = setTimeout(() => {
      fetchLgaSuggestions(countryCode, stateCode, qNorm).catch((e) => {
        console.warn('LGA autocomplete fetch failed', e?.message || e);
      });
    }, 300);

    return () => {
      if (lgaDebounceRef.current) clearTimeout(lgaDebounceRef.current);
    };
  }, [lgaInput, countryCode, stateCode, isEditingMeta]);

  async function fetchLgaSuggestions(country_code, state_code, normalizedQ) {
    setLoadingLgaSuggestions(true);
    try {
      const { data, error } = await supabase
        .from('locations')
        .select('id, lga, normalized_lga, usage_count')
        .eq('country_code', country_code)
        .eq('state_code', state_code)
        .ilike('normalized_lga', `%${normalizedQ}%`)
        .order('usage_count', { ascending: false })
        .order('lga', { ascending: true })
        .limit(10);

      if (error) throw error;

      setLgaSuggestions(data || []);
      setShowLgaSuggestions(true);
    } finally {
      setLoadingLgaSuggestions(false);
    }
  }

  function onSelectLgaSuggestion(item) {
    setLgaInput(formatLgaForDisplay(item.lga || item.normalized_lga || ''));
    setShowLgaSuggestions(false);
    Keyboard.dismiss();
  }

  useEffect(() => {
    if (!isEditingMeta) return;
    if (addressDebounceRef.current) clearTimeout(addressDebounceRef.current);

    const q = (addressInput || '').trim();
    if (q.length < 3) {
      setAddressSuggestions([]);
      setShowAddressSuggestions(false);
      return;
    }

    addressDebounceRef.current = setTimeout(() => {
      fetchAddressSuggestions(q);
    }, 300);

    return () => {
      if (addressDebounceRef.current) clearTimeout(addressDebounceRef.current);
    };
  }, [addressInput, isEditingMeta]);

  async function fetchAddressSuggestions(query) {
    setLoadingAddressSuggestions(true);
    try {
      const rows = await fetchAutocompleteSuggestions(query, 8);
      setAddressSuggestions(rows || []);
      setShowAddressSuggestions((rows || []).length > 0);
    } catch (err) {
      console.warn('fetchAddressSuggestions failed:', err?.message || err);
      setAddressSuggestions([]);
      setShowAddressSuggestions(false);
    } finally {
      setLoadingAddressSuggestions(false);
    }
  }

  function onSelectAddressSuggestion(item) {
    setAddressInput(formatAutocompleteResult(item) || item.address_line1 || item.formatted || '');
    if (item.lat != null && item.lon != null) {
      setAddressLat(Number(item.lat));
      setAddressLng(Number(item.lon));
    }
    setShowAddressSuggestions(false);
    Keyboard.dismiss();
  }

  // Directly request & apply device location (no disclosure modal here)
  async function onUseCurrentLocation() {
    if (!isEditingMeta) return;

    try {
      const res = await requestAndFetchLocation();

      if (!res?.granted) {
        Alert.alert(
          'Permission denied',
          'Location permission was not granted.'
        );
        return;
      }

      if (res.lat == null || res.lng == null) {
        Alert.alert(
          'Location error',
          'Unable to fetch coordinates.'
        );
        return;
      }

      setAddressLat(Number(res.lat));
      setAddressLng(Number(res.lng));
      setAddressInput(res.address || '');
      setShowAddressSuggestions(false);

    } catch {
      Alert.alert(
        'Error',
        'Failed to fetch current location.'
      );
    }
  }

  async function upsertLgaLocation(country_code, state_code, lgaDisplay, normalizedLga) {
    if (!country_code || !state_code || !normalizedLga) return;

    try {
      const { data: existing, error: findErr } = await supabase
        .from('locations')
        .select('id, usage_count')
        .eq('country_code', country_code)
        .eq('state_code', state_code)
        .eq('normalized_lga', normalizedLga)
        .maybeSingle();

      if (findErr) throw findErr;

      if (existing) {
        const { error: updateErr } = await supabase
          .from('locations')
          .update({ usage_count: (existing.usage_count || 0) + 1, lga: lgaDisplay })
          .eq('id', existing.id);
        if (updateErr) throw updateErr;
      } else {
        const { error: insertErr } = await supabase.from('locations').insert({
          country_code,
          state_code,
          lga: lgaDisplay,
          normalized_lga: normalizedLga,
          usage_count: 1,
        });
        if (insertErr) throw insertErr;
      }
    } catch (err) {
      console.warn('upsertLgaLocation failed:', err?.message || err);
    }
  }

  async function handleSaveProfile() {
    let userId = currentUser?.id;

    if (!userId) {
      const { data: authData, error: authErr } = await supabase.auth.getUser();
      if (authErr || !authData?.user?.id) {
        return Alert.alert('Not logged in', 'Please sign in again.');
      }
      userId = authData.user.id;
    }

    if (!countryCode || !countryName) return Alert.alert('Validation', 'Please select a country.');
    if (!stateCode || !stateName) return Alert.alert('Validation', 'Please select a state.');

    const typedLga = (lgaInput || '').trim();
    const normalized = normalizeLgaForSearch(typedLga);

    if (!typedLga) return Alert.alert('Validation', 'Please enter/select your LGA.');

    if (!addressInput?.trim() || addressLat == null || addressLng == null) {
      return Alert.alert(
        'Validation',
        'Please set your exact address (select from suggestions or use current location).'
      );
    }

    setSaving(true);
    try {
      const profilePayload = {
        country: countryName,
        country_code: countryCode,
        state: stateName,
        state_code: stateCode,
        local_government_area: typedLga || null,
        lga_normalized: normalized || null,
        address: addressInput?.trim() || null,
        latitude: Number(addressLat),
        longitude: Number(addressLng),
        location_updated_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from('profiles')
        .update(profilePayload)
        .eq('id', userId);

      if (error) throw error;

      // Fire-and-forget: sync this LGA into the shared locations table
      await upsertLgaLocation(
        countryCode,
        stateCode,
        typedLga,
        normalized
      );

      // Update local store with authoritative saved values
      setCurrentUserProfile({
        ...(currentUserProfile || {}),
        ...profilePayload,
      });

      setProfilePopupShown?.(true);
      setIsEditingMeta(false);

      Alert.alert('Saved', 'Profile and location updated successfully.', [
        {
          text: 'OK',
          onPress: () => {
            // Opened from the Profile screen: just go back to it
            if (route?.params?.fromProfile && navigation?.canGoBack?.()) {
              navigation.goBack();
              return;
            }
            // navigate back to Home and trigger its refresh handler
            navigation.navigate('Home', { refreshHome: Date.now() });
          },
        },
      ]);
    } catch (err) {
      Alert.alert('Error', err?.message || 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  }

  const headerAndForm = (
    <View>
      {route?.params?.fromProfile && navigation?.canGoBack?.() && (
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="arrow-back" size={22} color={colors.text} />
          <Text style={[styles.backBtnText, { color: colors.text }]}>Back</Text>
        </TouchableOpacity>
      )}

      <Text style={[styles.title, { color: colors.text }]}>Complete Profile</Text>
      <Text style={[styles.subtitle, { color: colors.textMuted }]}>
        Save your Country, State, LGA and exact address for provider matching.
      </Text>

      {(hasSavedMeta || hasSavedAddress) && !isEditingMeta && (
        <TouchableOpacity style={[styles.editBtn, { backgroundColor: colors.primaryLight }]} onPress={() => setIsEditingMeta(true)}>
          <Text style={[styles.editBtnText, { color: colors.primary }]}>Enable Edit (Country / State / LGA / Address)</Text>
        </TouchableOpacity>
      )}

      <Text style={[styles.label, { color: colors.text }]}>Country</Text>
      <TouchableOpacity
        disabled={!isEditingMeta}
        style={[
          styles.selector,
          !isEditingMeta && styles.disabled,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
        onPress={() => setShowCountryModal(true)}
      >
        <Text style={{ color: countryName ? colors.text : colors.textMuted }}>
          {countryName || 'Select Country'}
        </Text>
      </TouchableOpacity>

      <Text style={[styles.label, { color: colors.text }]}>State</Text>
      <TouchableOpacity
        disabled={!isEditingMeta}
        style={[
          styles.selector,
          !isEditingMeta && styles.disabled,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
        onPress={() => {
          if (!countryCode) return Alert.alert('Select country first');
          setShowStateModal(true);
        }}
      >
        <Text style={{ color: stateName ? colors.text : colors.textMuted }}>
          {stateName || 'Select State'}
        </Text>
      </TouchableOpacity>

      <Text style={[styles.label, { color: colors.text }]}>Local Government Area (LGA)</Text>
      <TextInput
        editable={isEditingMeta}
        value={lgaInput}
        onChangeText={setLgaInput}
        placeholder="Type to search or enter a new LGA"
        placeholderTextColor={colors.inputPlaceholder}
        style={[
          styles.input,
          !isEditingMeta && styles.disabled,
          { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.inputText },
        ]}
        onFocus={() => {
          if (lgaSuggestions.length > 0 && isEditingMeta) setShowLgaSuggestions(true);
        }}
      />

      {loadingLgaSuggestions && isEditingMeta && (
        <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 8 }} />
      )}

      {showLgaSuggestions && lgaSuggestions.length > 0 && isEditingMeta && (
        <View style={[styles.suggestionsBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <FlatList
            data={lgaSuggestions}
            keyExtractor={(i) => String(i.id)}
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.suggestionRow} onPress={() => onSelectLgaSuggestion(item)}>
                <Text style={[styles.suggestionText, { color: colors.text }]}>{item.lga}</Text>
                <Text style={[styles.suggestionMeta, { color: colors.textMuted }]}>{item.usage_count || 0} uses</Text>
              </TouchableOpacity>
            )}
            keyboardShouldPersistTaps="always"
          />
        </View>
      )}

      <Text style={[styles.label, { color: colors.text }]}>Address</Text>
      <TextInput
        editable={isEditingMeta}
        value={addressInput}
        onChangeText={(t) => {
          if (!isEditingMeta) return;
          setAddressInput(t);
          setAddressLat(null);
          setAddressLng(null);
        }}
        placeholder="Search and select your exact address"
        placeholderTextColor={colors.inputPlaceholder}
        style={[
          styles.input,
          !isEditingMeta && styles.disabled,
          { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.inputText },
        ]}
        onFocus={() => {
          if (addressSuggestions.length > 0 && isEditingMeta) setShowAddressSuggestions(true);
        }}
      />
      <TouchableOpacity
        disabled={!isEditingMeta}
        style={[
          styles.useCurrentBtn,
          !isEditingMeta && styles.disabled,
          { backgroundColor: colors.primaryLight },
        ]}
        onPress={onUseCurrentLocation}
      >
        <Text
          style={[
            styles.useCurrentBtnText,
            { color: colors.primary },
          ]}
        >
          Use my current location
        </Text>
      </TouchableOpacity>

      {loadingAddressSuggestions && isEditingMeta && (
        <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 8 }} />
      )}

      {showAddressSuggestions && addressSuggestions.length > 0 && isEditingMeta && (
        <View style={[styles.suggestionsBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <FlatList
            data={addressSuggestions}
            keyExtractor={(i, idx) => String(i.place_id || idx)}
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.suggestionRow} onPress={() => onSelectAddressSuggestion(item)}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.suggestionText, { color: colors.text }]} numberOfLines={1}>
                    {formatAutocompleteResult(item)}
                  </Text>
                  {!!(item.city || item.state || item.country) && (
                    <Text style={[styles.suggestionMeta, { color: colors.textMuted }]} numberOfLines={1}>
                      {[item.city, item.state, item.country].filter(Boolean).join(', ')}
                    </Text>
                  )}
                </View>
              </TouchableOpacity>
            )}
            keyboardShouldPersistTaps="always"
          />
        </View>
      )}

      {addressLat != null && addressLng != null && (
        <Text style={[styles.coordsText, { color: colors.textMuted }]}>
          Selected coordinates: {Number(addressLat).toFixed(6)}, {Number(addressLng).toFixed(6)}
        </Text>
      )}

      <TouchableOpacity style={[styles.saveButton, { backgroundColor: colors.primary }]} onPress={handleSaveProfile} disabled={saving}>
        {saving ? <ActivityIndicator color={colors.textInverse} /> : <Text style={[styles.saveButtonText, { color: colors.textInverse }]}>Save</Text>}
      </TouchableOpacity>
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'android' ? 24 : 0}
    >
      <SafeAreaView style={[styles.container, { paddingTop: TOP_OFFSET, backgroundColor: colors.background }]}>
        <FlatList
          data={[]}
          keyExtractor={(_, i) => String(i)}
          ListHeaderComponent={headerAndForm}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 32 }}
        />

        <Modal visible={showCountryModal} onRequestClose={() => setShowCountryModal(false)} animationType="slide">
          <SafeAreaView style={[styles.modalContainer, { paddingTop: TOP_OFFSET, backgroundColor: colors.background }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Select Country</Text>
              <TouchableOpacity onPress={() => setShowCountryModal(false)}>
                <Text style={[styles.modalClose, { color: colors.primary }]}>Close</Text>
              </TouchableOpacity>
            </View>

            <FlatList
              data={countries}
              keyExtractor={(c) => c.isoCode}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.itemRow, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}
                  onPress={() => {
                    setCountryCode(item.isoCode);
                    setCountryName(item.name);
                    setShowCountryModal(false);
                  }}
                >
                  <Text style={[styles.itemText, { color: colors.text }]}>{item.name}</Text>
                </TouchableOpacity>
              )}
              keyboardShouldPersistTaps="handled"
            />
          </SafeAreaView>
        </Modal>

        <Modal visible={showStateModal} onRequestClose={() => setShowStateModal(false)} animationType="slide">
          <SafeAreaView style={[styles.modalContainer, { paddingTop: TOP_OFFSET, backgroundColor: colors.background }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Select State</Text>
              <TouchableOpacity onPress={() => setShowStateModal(false)}>
                <Text style={[styles.modalClose, { color: colors.primary }]}>Close</Text>
              </TouchableOpacity>
            </View>

            <FlatList
              data={states}
              keyExtractor={(s) => `${s.isoCode}`}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.itemRow, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}
                  onPress={() => {
                    setStateCode(item.isoCode);
                    setStateName(item.name);
                    setShowStateModal(false);
                  }}
                >
                  <Text style={[styles.itemText, { color: colors.text }]}>{item.name}</Text>
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <Text style={{ textAlign: 'center', marginTop: 16, color: colors.textMuted }}>
                  No states
                </Text>
              }
              keyboardShouldPersistTaps="handled"
            />
          </SafeAreaView>
        </Modal>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 10 },
  backBtnText: { fontSize: 15, fontWeight: '600' },
  container: { flex: 1, backgroundColor: '#fff', paddingHorizontal: 18 },
  title: { fontSize: 22, fontWeight: '800', marginBottom: 6 },
  subtitle: { color: '#666', marginBottom: 16 },
  label: { marginTop: 12, marginBottom: 8, fontWeight: '700' },

  selector: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 12,
    backgroundColor: '#F8FAFC',
  },
  input: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 12,
    backgroundColor: '#fff',
  },
  disabled: { opacity: 0.6 },

  editBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#EEF2FF',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 8,
  },
  editBtnText: { color: '#4338CA', fontWeight: '700', fontSize: 12 },

  useCurrentBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    backgroundColor: '#FCE7F3',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  useCurrentBtnText: {
    color: '#e546b3',
    fontWeight: '700',
    fontSize: 13,
  },

  suggestionsBox: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    marginTop: 8,
    maxHeight: 220,
    backgroundColor: '#fff',
  },
  suggestionRow: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  suggestionText: { fontSize: 15, color: '#111' },
  suggestionMeta: { fontSize: 12, color: '#64748B' },

  coordsText: { marginTop: 8, fontSize: 12, color: '#64748B' },

  saveButton: {
    marginTop: 20,
    backgroundColor: '#e546b3',
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 20,
  },
  saveButtonText: { color: '#fff', fontWeight: '700', fontSize: 16 },

  modalContainer: { flex: 1, backgroundColor: '#fff' },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  modalClose: { color: '#e546b3', fontWeight: '700' },
  itemRow: { padding: 14, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  itemText: { fontSize: 16 },
});