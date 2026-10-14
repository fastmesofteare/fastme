// pages/home.js
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import NetInfo from '@react-native-community/netinfo';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  TextInput,
  FlatList,
  Modal,
  ActivityIndicator,
  Alert,
  Dimensions,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView as SafeAreaViewContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useFocusEffect } from '@react-navigation/native';
import { Image as ExpoImage } from 'expo-image';
import * as Contacts from 'expo-contacts/legacy';
import { Linking } from 'react-native'; // Ensure Linking is imported at the top

import { supabase } from '../confi/supabase';
import { useProviderStore } from '../store/useProviderStore';
import ProviderSearchSheet from '../components/ProviderSearchSheet';
import SearchElectricianSheet from '../components/SearchElectricianSheet';
import IncomingRequestBanner from '../components/IncomingRequestBanner';
import VerifiedBadge from '../components/VerifiedBadge';
import FastmeAIChatModal from '../components/FastmeAIChatModal';
import CancelBookingRequestModal from '../components/CancelBookingRequestModal';
import ContactDisclosureModal from '../components/ContactDisclosureModal';
import { checkLocationPermission, requestAndFetchLocation } from '../utils/ensureLocation';
import { useTheme } from '../context/ThemeContext';
import { useHomeStore } from '../zustand/homeZustand';
import { initHomeDb, getCachedProviders, cacheProviders } from '../Sqlite/homeSqlite';
import { onRequestChange } from '../Sqlite/requestSqlite';
import { PromoCarousel, CategoryStrip, ProviderGridList } from '../FlashList/homeFlashList';
import { sendFastmeAiMessage } from '../services/fastmeAi';

const { width } = Dimensions.get('window');
const PROMO_ITEM_WIDTH = width;

const PAGE_SIZE = 10;
const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const HOME_REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const ADDRESS_RADIUS_METERS = 500;

const STANDARD_CATEGORIES = [
  { id: 'plumber', label: 'Plumber', icon: 'plumbing', profession: 'Plumber' },
  { id: 'painter', label: 'Painter', icon: 'format-paint', profession: 'Painter' },
  { id: 'electrician', label: 'Electrical', icon: 'electrical-services', profession: 'Electrician' },
  { id: 'cleaning', label: 'Cleaning', icon: 'cleaning-services', profession: 'Cleaner' },
  { id: 'handyman', label: 'Handyman', icon: 'build', profession: 'Carpenter' },
  { id: 'ac-repair', label: 'AC Repair', icon: 'ac-unit', profession: 'AC Technician' },
];

const PROMO_SLIDES = [
  {
    id: 'ai_diagnosis',
    badge: 'AI Smart Assist',
    icon: 'sparkles',
    title: 'Having trouble explaining the fault?',
    subtitle: 'Fastme AI analyzes your description or photos to diagnose faults and match verified artisans near you.',
    buttonLabel: 'Ask AI Now',
    action: 'ai_chat',
  },
  {
    id: 'browse',
    badge: 'Verified Services',
    icon: 'verified',
    title: 'Need a professional service today?',
    subtitle: 'Connect with certified electricians, plumbers, and technicians within your neighborhood in minutes.',
    buttonLabel: 'Explore Services',
    action: 'browse',
  },
];

const normalizeLga = (text) => {
  if (!text) return '';
  return String(text)
    .toLowerCase()
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
};

const locationModeStorageKey = (userId) => `fastme_location_match_mode_${userId}`;
const contactConsentStorageKey = (userId) => `fastme_contact_consent_${userId}`;

const hasValidCoords = (lat, lng) =>
  Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));

const calculateDistance = (lat1, lng1, lat2, lng2) => {
  if (
    lat1 == null || lng1 == null || lat2 == null || lng2 == null ||
    Number.isNaN(Number(lat1)) || Number.isNaN(Number(lng1)) ||
    Number.isNaN(Number(lat2)) || Number.isNaN(Number(lng2))
  ) return null;

  const R = 6371000;
  const dLat = ((Number(lat2) - Number(lat1)) * Math.PI) / 180;
  const dLng = ((Number(lng2) - Number(lng1)) * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((Number(lat1) * Math.PI) / 180) *
      Math.cos((Number(lat2) * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const formatDistance = (meters) => {
  if (meters == null) return '—';
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)}km`;
};

const isProviderOnline = (provider) => {
  if (provider?.last_seen) {
    return Date.now() - new Date(provider.last_seen).getTime() < ONLINE_WINDOW_MS;
  }
  return !!provider?.is_online;
};

const UploadingBanner = React.memo(({ isUploading, uploadProgress, uploadError }) => {
  const { colors } = useTheme();
  if (!isUploading && !uploadError) return null;

  return (
    <View style={[
      styles.uploadBanner,
      { backgroundColor: uploadError ? '#FEE2E2' : colors.surfaceSecondary }
    ]}>
      {isUploading ? (
        <>
          <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 10 }} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.uploadText, { color: colors.text }]}>
              Posting your update...
            </Text>
            {uploadProgress > 0 && (
              <View style={styles.progressBarBackground}>
                <View style={[styles.progressBarFill, { width: `${uploadProgress}%`, backgroundColor: colors.primary }]} />
              </View>
            )}
          </View>
        </>
      ) : uploadError ? (
        <>
          <Icon name="error-outline" size={20} color="#DC2626" style={{ marginRight: 8 }} />
          <Text style={[styles.uploadText, { color: '#DC2626', flex: 1 }]}>
            Failed to share post. Tap to retry.
          </Text>
        </>
      ) : null}
    </View>
  );
});

const BookingSheet = React.memo(({
  visible,
  bookingTarget,
  bookingDescription,
  onDescriptionChange,
  onHireSingle,
  onPublicSearch,
  onClose,
}) => {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const targetName = bookingTarget?.full_name || 'Provider';
  const targetProfession = (bookingTarget?.profession || 'Artisan').toLowerCase();

  const [polishing, setPolishing] = useState(false);

  const handleRefineDescription = async () => {
    const raw = (bookingDescription || '').trim();
    if (!raw) {
      Alert.alert(
        'Nothing to refine',
        'Please type a brief summary of what needs fixing first, and AI will polish and format it for you.'
      );
      return;
    }

    setPolishing(true);
    try {
      const prompt = `Rewrite and polish the following service request clearly and concisely for a ${targetProfession}. Fix any grammar or spelling mistakes, make it sound professional and easy for the artisan to understand immediately. Return ONLY the refined description text without greetings, extra quotes or commentary:\n\n"${raw}"`;

      const improved = await sendFastmeAiMessage({
        message: prompt,
        conversation: [],
      });

      const cleaned = (improved || '')
        .replace(/\[\[TRADE:\s*[^\]]+\]\]/gi, '')
        .replace(/^["']|["']$/g, '')
        .trim();

      if (cleaned) {
        onDescriptionChange(cleaned);
      }
    } catch (err) {
      Alert.alert('AI Helper', 'Could not polish text right now. Please check your connection.');
    } finally {
      setPolishing(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'android' ? 24 : 0}
      >
        <View style={[styles.hireSheetContent, { backgroundColor: colors.surface }]}>
          <View style={styles.hireSheetHeader}>
            <Text style={[styles.hireSheetTitle, { color: colors.text }]}>Hire Now</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtnIcon}>
              <Icon name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.requestingLabel, { color: colors.textSecondary }]}>
            Requesting: <Text style={{ color: colors.text, fontWeight: '700' }}>{targetName}</Text>
          </Text>

          <View style={styles.describeContainer}>
            <View style={styles.aiBadgeRow}>
              <View style={styles.aiLabelPill}>
                <Icon name="auto-awesome" size={14} color="#C026D3" />
                <Text style={styles.aiLabelText}>Smart Brief</Text>
              </View>

              <TouchableOpacity
                style={styles.aiActionBtn}
                onPress={handleRefineDescription}
                disabled={polishing}
                activeOpacity={0.7}
              >
                {polishing ? (
                  <ActivityIndicator size="small" color="#C026D3" />
                ) : (
                  <>
                    <Icon name="spellcheck" size={16} color="#C026D3" />
                    <Text style={styles.aiActionText}>Polish & Fix Details</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            <TextInput
              style={[
                styles.hireSheetInput,
                {
                  backgroundColor: colors.surfaceSecondary || (isDark ? '#1E293B' : '#F8FAFC'),
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              placeholder="Describe your issue or type notes, then tap 'Polish & Fix Details' to clean it up..."
              placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
              value={bookingDescription}
              onChangeText={onDescriptionChange}
              multiline
            />
          </View>

          <TouchableOpacity style={styles.btnHireSingle} onPress={onHireSingle} activeOpacity={0.85}>
            <Text style={styles.btnHireSingleText}>Hire {targetName}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.btnBroadcastSearch} onPress={onPublicSearch} activeOpacity={0.85}>
            <Text style={styles.btnBroadcastSearchText}>Search {targetProfession}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btnCancelHire, { backgroundColor: colors.surfaceSecondary || (isDark ? '#1E293B' : '#F1F5F9') }]}
            onPress={onClose}
            activeOpacity={0.85}
          >
            <Text style={[styles.btnCancelHireText, { color: colors.text }]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
});

const HireAddressSheet = React.memo(({
  visible,
  value,
  onChangeText,
  onUseCurrentLocation,
  fetchingCurrentLocation,
  onSave,
  onClose,
}) => {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'android' ? 24 : 0}
      >
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Where should we send the provider?</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeCircle}>
              <Icon name="close" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>
          <Text style={styles.bookingSheetText}>
            We need an address before we can send your request.
          </Text>
          <TextInput
            style={styles.modalInput}
            placeholder="Type your address"
            placeholderTextColor={colors.inputPlaceholder}
            value={value}
            onChangeText={onChangeText}
            multiline
            autoFocus
          />
          <TouchableOpacity style={styles.saveBtn} onPress={onSave}>
            <Text style={styles.saveBtnText}>Save & Continue</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.useCurrentLocationBtn, { alignSelf: 'center', marginTop: 12 }]}
            disabled={fetchingCurrentLocation}
            onPress={onUseCurrentLocation}
          >
            {fetchingCurrentLocation ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Icon name="my-location" size={14} color={colors.primary} />
            )}
            <Text style={styles.useCurrentLocationText}>
              {fetchingCurrentLocation ? 'Fetching location...' : 'Use my current location'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.saveBtn, { backgroundColor: colors.surfaceSecondary, marginTop: 8 }]} onPress={onClose}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
});

const CategoriesModal = React.memo(({ visible, onClose, allCategories, onSelectCategory, categoryCounts }) => {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>All Services</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeCircle}>
              <Icon name="close" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>
          <FlatList
            data={allCategories}
            numColumns={3}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.categoryItem}
                onPress={() => {
                  onSelectCategory(item);
                  onClose();
                }}
              >
                <View style={styles.categoryIconContainer}>
                  <Icon name={item.icon} size={32} color={colors.primary} />
                </View>
                <Text style={styles.categoryLabel}>{item.label}</Text>
                <Text style={styles.categoryCount}>({categoryCounts[item.profession] || 0})</Text>
              </TouchableOpacity>
            )}
            style={styles.categoriesModalList}
            contentContainerStyle={styles.categoriesModalListContent}
            columnWrapperStyle={styles.categoriesGrid}
            showsVerticalScrollIndicator={false}
          />
        </View>
      </View>
    </Modal>
  );
});

const HomeListHeader = React.memo(function HomeListHeader({
  styles,
  colors,
  isUploadingPost,
  uploadProgress,
  uploadError,
  topSearchQuery,
  setTopSearchQuery,
  promoScrollRef,
  handlePromoAction,
  availableCategories,
  selectedCategoryFilter,
  categoryCounts,
  setSelectedCategoryFilter,
  setShowCategoriesModal,
  nearbyTab,
  setNearbyTab,
  setVisibleCount,
  handlePressContactsTab,
  contactsLoading,
}) {
  return (
    <View style={{ paddingBottom: 12 }}>
      <UploadingBanner
        isUploading={isUploadingPost}
        uploadProgress={uploadProgress}
        uploadError={uploadError}
      />

      <View style={[styles.topSearchContainer, { backgroundColor: colors.surface, borderBottomColor: colors.borderLight }]}>
        <View
          style={[
            styles.searchInputWrapper,
            {
              backgroundColor: colors.surfaceSecondary || colors.background,
              borderColor: colors.border,
            },
          ]}
        >
          <Icon name="search" size={20} color={colors.textSecondary} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            placeholder="Search any provider..."
            placeholderTextColor={colors.textMuted || colors.textSecondary}
            value={topSearchQuery}
            onChangeText={setTopSearchQuery}
          />
        </View>
      </View>

      <PromoCarousel
        ref={promoScrollRef}
        slides={PROMO_SLIDES}
        itemWidth={PROMO_ITEM_WIDTH}
        styles={styles}
        onPromoAction={handlePromoAction}
        heroImageSource={require('../assets/header-hero.png')}
      />

      {availableCategories.length > 0 && (
        <CategoryStrip
          categories={availableCategories.slice(0, 4)}
          selectedCategoryFilter={selectedCategoryFilter}
          categoryCounts={categoryCounts}
          styles={styles}
          colors={colors}
          onToggleCategory={(item) => {
            if (selectedCategoryFilter?.id === item.id) {
              setSelectedCategoryFilter(null);
            } else {
              setSelectedCategoryFilter(item);
            }
          }}
          onPressMore={() => setShowCategoriesModal(true)}
          showMore={availableCategories.length > 4}
        />
      )}

      <View style={styles.nearbyHeaderRow}>
        <Text style={styles.sectionTitle}>
          Nearby 
          {selectedCategoryFilter && <Text style={{ color: colors.primary }}> • {selectedCategoryFilter.label}</Text>}
        </Text>

        <View style={styles.nearbyTabsRow}>
          <TouchableOpacity
            style={[styles.nearbyTab, nearbyTab === 'active' && styles.nearbyTabActiveOnline]}
            onPress={() => {
              setNearbyTab('active');
              setVisibleCount(PAGE_SIZE);
            }}
          >
            <Text style={[styles.nearbyTabText, nearbyTab === 'active' && styles.nearbyTabTextActive]}>Active</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.nearbyTab, nearbyTab === 'online' && styles.nearbyTabActiveOffline]}
            onPress={() => {
              setNearbyTab('online');
              setVisibleCount(PAGE_SIZE);
            }}
          >
            <Text style={[styles.nearbyTabText, nearbyTab === 'online' && styles.nearbyTabTextActiveOffline]}>
              Online
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.nearbyTab, nearbyTab === 'contacts' && styles.nearbyTabActiveOnline]}
            onPress={handlePressContactsTab}
          >
            {nearbyTab === 'contacts' && contactsLoading ? (
              <ActivityIndicator size="small" color={colors.textInverse || '#FFFFFF'} />
            ) : (
              <Text style={[styles.nearbyTabText, nearbyTab === 'contacts' && styles.nearbyTabTextActive]}>
                Contacts
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
});

const HomeListFooter = React.memo(function HomeListFooter({
  styles,
  visibleCount,
  totalCount,
  setVisibleCount,
}) {
  if (visibleCount >= totalCount) return null;
  return (
    <View style={{ paddingHorizontal: 16, marginBottom: 32 }}>
      <TouchableOpacity
        style={styles.showMoreBtn}
        onPress={() => setVisibleCount((v) => Math.min(v + PAGE_SIZE, totalCount))}
      >
        <Text style={styles.showMoreText}>Show me more</Text>
      </TouchableOpacity>
    </View>
  );
});

export default function UserDashboard({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [currentUser, setCurrentUser] = useState(null);
  const [profileAvatarUri, setProfileAvatarUri] = useState(null);
  const [isUserVerified, setIsUserVerified] = useState(false);
  const [myAddress, setMyAddress] = useState('');
  const [myLocation, setMyLocation] = useState(null);

  const [headerLoaded, setHeaderLoaded] = useState(false);
  const [providersLoading, setProvidersLoading] = useState(true);

  const [myCountry, setMyCountry] = useState('');
  const [myState, setMyState] = useState('');
  const [myLga, setMyLga] = useState('');
  const [myLgaNormalized, setMyLgaNormalized] = useState('');
  const [isConnected, setIsConnected] = useState(true);

  const [publicSearchVisible, setPublicSearchVisible] = useState(false);
  const [publicCandidates, setPublicCandidates] = useState([]);

  const [isUploadingPost, setIsUploadingPost] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState(false);
  const [showAiChatModal, setShowAiChatModal] = useState(false);

  // Cancellation Modal States
  const [cancelBookingVisible, setCancelBookingVisible] = useState(false);
  const [cancelBookingLoading, setCancelBookingLoading] = useState(false);
  const [bookingToCancel, setBookingToCancel] = useState(null);

  // Contact Prominent Disclosure Modal State
  const [showContactDisclosure, setShowContactDisclosure] = useState(false);

  const lastLeftHomeAtRef = useRef(null);
  const pendingHireProviderRef = useRef(null);
  const pendingLocationSuccessRef = useRef(null);
  const inFlightBookingRef = useRef(null);
  const promoScrollRef = useRef(null);
  const promoAutoScrollRef = useRef(null);

  const topSearchQuery = useHomeStore(useCallback((s) => s.topSearchQuery, []));
  const setTopSearchQuery = useHomeStore(useCallback((s) => s.setTopSearchQuery, []));
  const selectedCategoryFilter = useHomeStore(useCallback((s) => s.selectedCategoryFilter, []));
  const setSelectedCategoryFilter = useHomeStore(useCallback((s) => s.setSelectedCategoryFilter, []));
  const nearbyTab = useHomeStore(useCallback((s) => s.nearbyTab, []));
  const setNearbyTab = useHomeStore(useCallback((s) => s.setNearbyTab, []));
  const visibleCount = useHomeStore(useCallback((s) => s.visibleCount, []));
  const setVisibleCount = useHomeStore(useCallback((s) => s.setVisibleCount, []));
  const setActivePromoIndex = useHomeStore(useCallback((s) => s.setActivePromoIndex, []));
  const bookingTarget = useHomeStore(useCallback((s) => s.bookingTarget, []));
  const setBookingTarget = useHomeStore(useCallback((s) => s.setBookingTarget, []));
  const bookingDescription = useHomeStore(useCallback((s) => s.bookingDescription, []));
  const setBookingDescription = useHomeStore(useCallback((s) => s.setBookingDescription, []));
  const bookingSheetVisible = useHomeStore(useCallback((s) => s.bookingSheetVisible, []));
  const setBookingSheetVisible = useHomeStore(useCallback((s) => s.setBookingSheetVisible, []));
  const searchSheetVisible = useHomeStore(useCallback((s) => s.searchSheetVisible, []));
  const setSearchSheetVisible = useHomeStore(useCallback((s) => s.setSearchSheetVisible, []));
  const searchCandidates = useHomeStore(useCallback((s) => s.searchCandidates, []));
  const setSearchCandidates = useHomeStore(useCallback((s) => s.setSearchCandidates, []));
  const searchRequestDescription = useHomeStore(useCallback((s) => s.searchRequestDescription, []));
  const setSearchRequestDescription = useHomeStore(useCallback((s) => s.setSearchRequestDescription, []));
  const showCategoriesModal = useHomeStore(useCallback((s) => s.showCategoriesModal, []));
  const setShowCategoriesModal = useHomeStore(useCallback((s) => s.setShowCategoriesModal, []));
  const showQuickProfile = useHomeStore(useCallback((s) => s.showQuickProfile, []));
  const setShowQuickProfile = useHomeStore(useCallback((s) => s.setShowQuickProfile, []));
  const selectedProfile = useHomeStore(useCallback((s) => s.selectedProfile, []));
  const setSelectedProfile = useHomeStore(useCallback((s) => s.setSelectedProfile, []));
  const locationMenuVisible = useHomeStore(useCallback((s) => s.locationMenuVisible, []));
  const setLocationMenuVisible = useHomeStore(useCallback((s) => s.setLocationMenuVisible, []));
  const locationMatchMode = useHomeStore(useCallback((s) => s.locationMatchMode, []));
  const setLocationMatchMode = useHomeStore(useCallback((s) => s.setLocationMatchMode, []));
  const fetchingCurrentLocation = useHomeStore(useCallback((s) => s.fetchingCurrentLocation, []));
  const setFetchingCurrentLocation = useHomeStore(useCallback((s) => s.setFetchingCurrentLocation, []));
  const showMandatoryProfileModal = useHomeStore(useCallback((s) => s.showMandatoryProfileModal, []));
  const setShowMandatoryProfileModal = useHomeStore(useCallback((s) => s.setShowMandatoryProfileModal, []));
  const showLocationDisclosure = useHomeStore(useCallback((s) => s.showLocationDisclosure, []));
  const setShowLocationDisclosure = useHomeStore(useCallback((s) => s.setShowLocationDisclosure, []));
  const hireAddressSheetVisible = useHomeStore(useCallback((s) => s.hireAddressSheetVisible, []));
  const setHireAddressSheetVisible = useHomeStore(useCallback((s) => s.setHireAddressSheetVisible, []));
  const manualAddressInput = useHomeStore(useCallback((s) => s.manualAddressInput, []));
  const setManualAddressInput = useHomeStore(useCallback((s) => s.setManualAddressInput, []));

  const providers = useProviderStore(useCallback((s) => s.providers, []));
  const refreshing = useProviderStore(useCallback((s) => s.refreshing, []));
  const activeBooking = useProviderStore(useCallback((s) => s.activeBooking, []));
  const activeProviderBooking = useProviderStore(useCallback((s) => s.activeProviderBooking, []));
  const requestBadge = useProviderStore(useCallback((s) => s.requestBadge, []));
  const loadProviders = useProviderStore(useCallback((s) => s.loadProviders, []));
  const loadActiveBooking = useProviderStore(useCallback((s) => s.loadActiveBooking, []));
  const loadActiveProviderBooking = useProviderStore(useCallback((s) => s.loadActiveProviderBooking, []));
  const sendBookingRequest = useProviderStore(useCallback((s) => s.sendBookingRequest, []));
  const cancelBookingRequest = useProviderStore(useCallback((s) => s.cancelBookingRequest, []));
  const updateBadges = useProviderStore(useCallback((s) => s.updateBadges, []));
  const setRefreshing = useProviderStore(useCallback((s) => s.setRefreshing, []));
  const setProviderOnlineStatus = useProviderStore(useCallback((s) => s.setProviderOnlineStatus, []));
  const contacts = useProviderStore(useCallback((s) => s.contacts, []));
  const contactsLoading = useProviderStore(useCallback((s) => s.contactsLoading, []));
  const loadRegisteredContacts = useProviderStore(useCallback((s) => s.loadRegisteredContacts, []));

  const contactsFetchedRef = useRef(false);

  const blockIfActiveBooking = useCallback(() => {
    const isSentActive =
      !!activeBooking &&
      !['cancelled', 'declined', 'completed', 'rejected', 'expired'].includes(
        String(activeBooking.status || '').toLowerCase()
      );
    const isReceivedActive =
      !!activeProviderBooking &&
      !['cancelled', 'declined', 'completed', 'rejected', 'expired'].includes(
        String(activeProviderBooking.status || '').toLowerCase()
      );

    if (isSentActive || isReceivedActive) {
      Alert.alert(
        'Active Booking in Progress',
        "You cannot accept or send a booking request at the moment. Please complete your existing active request and try again."
      );
      return true;
    }
    return false;
  }, [activeBooking, activeProviderBooking]);

  const openCancelBookingPopup = useCallback((provider) => {
    if (!provider) return;

    setBookingToCancel({
      booking_id: provider.booking_id || null,
      provider_id: provider.id,
      provider_name: provider.full_name || 'this provider',
    });

    setCancelBookingVisible(true);
  }, []);

  // OPTIMISTIC CANCELLATION (ZERO UI DELAY)
  const confirmCancelBooking = useCallback(async () => {
    if (!currentUser?.id || !bookingToCancel?.booking_id) {
      Alert.alert(
        'Unable to cancel',
        'The booking request could not be identified. Please refresh and try again.'
      );
      return;
    }

    const { booking_id, provider_id } = bookingToCancel;

    setCancelBookingVisible(false);
    setBookingToCancel(null);

    const currentList = useProviderStore.getState().providers || [];
    const updatedList = currentList.map((p) => {
      if (p.id === provider_id || p.booking_id === booking_id) {
        return {
          ...p,
          bookingStatus: 'cancelled',
          booking_id: null,
        };
      }
      return p;
    });

    useProviderStore.setState({
      providers: updatedList,
      activeBooking: null,
    });

    cacheProviders(currentUser.id, updatedList).catch(() => {});

    try {
      supabase.functions
        .invoke('cancel-booking-request', {
          body: {
            booking_id: booking_id,
            user_id: currentUser.id,
            reason: 'search_cancelled',
          },
        })
        .then(() => {
          Promise.all([
            loadProviders(currentUser.id, null, { force: true }),
            loadActiveBooking(currentUser.id, { force: true }),
            loadActiveProviderBooking(currentUser.id, { force: true }),
            updateBadges(currentUser.id, { force: true }),
          ]);
        })
        .catch((err) => {
          console.warn('Background cancel edge function error:', err);
        });
    } catch (err) {
      console.warn('Optimistic cancel error:', err);
    }
  }, [
    currentUser?.id,
    bookingToCancel,
    loadProviders,
    loadActiveBooking,
    loadActiveProviderBooking,
    updateBadges,
  ]);

  useEffect(() => {
    if (route?.params?.autoBookSingleProvider) {
      const provider = route.params.autoBookSingleProvider;
      const desc = route.params.description || '';

      navigation.setParams({ autoBookSingleProvider: undefined, description: undefined });

      if (blockIfActiveBooking()) return;

      if (!myAddress) {
        pendingHireProviderRef.current = { provider, initialDescription: desc };
        setManualAddressInput('');
        setHireAddressSheetVisible(true);
        return;
      }

      setSearchRequestDescription(desc || null);
      setSearchCandidates([provider]);
      setSearchSheetVisible(true);
      return;
    }

    if (route?.params?.autoBroadcastTrade) {
      const trade = route.params.autoBroadcastTrade;
      const desc = route.params.description || '';

      navigation.setParams({ autoBroadcastTrade: undefined, description: undefined });

      if (blockIfActiveBooking()) return;

      if (!myAddress) {
        Alert.alert(
          'Address needed',
          'Please set your address first so we can find providers near you.'
        );
        return;
      }

      const tradeName = trade.trim().toLowerCase();

      const candidates = (providers || []).filter(
        (p) =>
          p.id !== currentUser?.id &&
          isProviderOnline(p) &&
          (p.profession || '').trim().toLowerCase() === tradeName
      );

      const resolvedCandidates =
        candidates.length > 0
          ? candidates
          : (providers || []).filter((p) =>
              (p.profession || '').toLowerCase().includes(tradeName)
            );

      setPublicCandidates(resolvedCandidates);
      setSearchRequestDescription(desc || null);
      setPublicSearchVisible(true);
    }
  }, [
    route?.params?.autoBookSingleProvider,
    route?.params?.autoBroadcastTrade,
    route?.params?.description,
    myAddress,
    providers,
    currentUser?.id,
    blockIfActiveBooking,
    setSearchRequestDescription,
    setSearchCandidates,
    setSearchSheetVisible,
    setPublicCandidates,
    setPublicSearchVisible,
    setHireAddressSheetVisible,
    setManualAddressInput,
    navigation,
  ]);

  useEffect(() => {
    if (route?.params?.selectedProfession) {
      const prof = route.params.selectedProfession;
      const match = availableCategories.find(
        (c) => c.profession?.toLowerCase() === prof.toLowerCase()
      );
      if (match) {
        setSelectedCategoryFilter(match);
      } else {
        setTopSearchQuery(prof);
      }
      navigation.setParams({ selectedProfession: undefined });
    }
  }, [route?.params?.selectedProfession, availableCategories, setSelectedCategoryFilter, setTopSearchQuery, navigation]);

  useEffect(() => {
    if (route?.params?.isUploadingPost) {
      setIsUploadingPost(true);
      setUploadProgress(route?.params?.progress || 0);
      setUploadError(false);
    }
    if (route?.params?.uploadComplete) {
      setIsUploadingPost(false);
      setUploadProgress(100);
      onRefresh();
    }
    if (route?.params?.uploadFailed) {
      setIsUploadingPost(false);
      setUploadError(true);
    }
  }, [route?.params?.isUploadingPost, route?.params?.progress, route?.params?.uploadComplete, route?.params?.uploadFailed]);

  const requireVerifiedUser = useCallback(() => {
    if (isUserVerified) return true;
    Alert.alert(
      "Premium Required",
      "You need a verified/premium account to send direct messages. Booking requests are still available to everyone.",
      [
        { text: 'Not Now', style: 'cancel' },
        {
          text: 'Get Verified',
          onPress: () => navigation.navigate('Profile', { screen: 'Verification' }),
        },
      ]
    );
    return false;
  }, [isUserVerified, navigation]);

  const cancelBookingForUser = useCallback(
    async (userId, providerId, bookingId = null) => {
      if (!userId || (!providerId && !bookingId)) return;
      try {
        if (inFlightBookingRef.current && inFlightBookingRef.current.providerId === providerId) {
          inFlightBookingRef.current.cancelled = true;
        }

        let targetBookingId = bookingId;

        if (!targetBookingId) {
          const { data: found, error: qErr } = await supabase
            .from('bookings')
            .select('id,status,created_at')
            .eq('user_id', userId)
            .eq('provider_id', providerId)
            .in('status', ['pending', 'created', 'processing', 'accepted'])
            .order('created_at', { ascending: false })
            .limit(1);

          if (!qErr && found && found.length > 0) {
            targetBookingId = found[0].id;
          }
        }

        const currentList = useProviderStore.getState().providers || [];
        const updatedList = currentList.map((p) =>
          p.id === providerId ? { ...p, bookingStatus: 'cancelled', booking_id: null } : p
        );
        useProviderStore.setState({ providers: updatedList, activeBooking: null });
        cacheProviders(userId, updatedList).catch(() => {});

        if (targetBookingId) {
          supabase.functions.invoke('cancel-booking-request', {
            body: {
              booking_id: targetBookingId,
              user_id: userId,
              reason: 'search_cancelled',
            },
          }).catch((err) => console.warn('cancel-booking-request background error', err));
        }

        Promise.all([
          loadProviders(userId, null, { force: true }),
          loadActiveBooking(userId, { force: true }),
          loadActiveProviderBooking(userId, { force: true }),
          updateBadges(userId, { force: true }),
        ]);
      } catch (err) {
        console.error('cancelBookingForUser error', err);
      }
    },
    [loadProviders, loadActiveBooking, loadActiveProviderBooking, updateBadges]
  );

  const handleRequestResolved = useCallback(async () => {
    if (!currentUser?.id) return;
    await Promise.all([
      loadProviders(currentUser.id, null, { force: true }),
      loadActiveBooking(currentUser.id, { force: true }),
      loadActiveProviderBooking(currentUser.id, { force: true }),
      updateBadges(currentUser.id, { force: true }),
    ]);
  }, [currentUser?.id, loadProviders, loadActiveBooking, loadActiveProviderBooking, updateBadges]);

  const checkUserLocation = useCallback(async () => {
    const status = await checkLocationPermission();
    pendingLocationSuccessRef.current = null;

    if (status === 'granted') {
      const { data: me } = await supabase
        .from('profiles')
        .select('latitude,longitude')
        .eq('id', currentUser.id)
        .maybeSingle();

      if (hasValidCoords(me?.latitude, me?.longitude)) return;
    }
    setShowLocationDisclosure(true);
  }, [currentUser?.id, setShowLocationDisclosure]);

  useEffect(() => {
    if (!currentUser?.id) return;
    checkUserLocation();
  }, [currentUser?.id, checkUserLocation]);

  useEffect(() => {
    initHomeDb().catch((err) => console.warn('initHomeDb error', err));
  }, []);

  useEffect(() => {
    if (!currentUser?.id || !onRequestChange) return;

    const unsubscribe = onRequestChange(() => {
      Promise.all([
        loadProviders(currentUser.id, null, { force: true }),
        loadActiveBooking(currentUser.id, { force: true }),
        loadActiveProviderBooking(currentUser.id, { force: true }),
        updateBadges(currentUser.id, { force: true }),
      ]);
    });

    return () => {
      unsubscribe();
    };
  }, [currentUser?.id, loadProviders, loadActiveBooking, loadActiveProviderBooking, updateBadges]);

  useEffect(() => {
    if (!currentUser?.id) return;
    let cancelled = false;

    getCachedProviders(currentUser.id)
      .then((cached) => {
        if (!cancelled && cached.length && useProviderStore.getState().providers.length === 0) {
          useProviderStore.setState({ providers: cached });
          const avatarUrls = cached.map((p) => p.avatar_url).filter(Boolean);
          if (avatarUrls.length) {
            ExpoImage.prefetch(avatarUrls, 'memory-disk').catch(() => {});
          }
        }
      })
      .catch((err) => console.warn('getCachedProviders error', err));

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  useEffect(() => {
    if (!currentUser?.id || !providers?.length) return;
    cacheProviders(currentUser.id, providers).catch((err) =>
      console.warn('cacheProviders error', err)
    );
    const avatarUrls = providers.map((p) => p.avatar_url).filter(Boolean);
    if (avatarUrls.length) {
      ExpoImage.prefetch(avatarUrls, 'memory-disk').catch(() => {});
    }
  }, [currentUser?.id, providers]);

  const loadMyProfileLocation = useCallback(async (userId) => {
    if (!userId) return;

    const { data: me } = await supabase
      .from('profiles')
      .select('avatar_url,is_verified,address,latitude,longitude,country,state,local_government_area,lga_normalized')
      .eq('id', userId)
      .maybeSingle();

    if (me?.avatar_url) setProfileAvatarUri(me.avatar_url);
    setIsUserVerified(me?.is_verified === true);
    setMyAddress(me?.address || '');

    const lat = me?.latitude != null ? Number(me.latitude) : null;
    const lng = me?.longitude != null ? Number(me.longitude) : null;
    setMyLocation(hasValidCoords(lat, lng) ? { lat, lng } : null);

    setMyCountry(me?.country || '');
    setMyState(me?.state || '');
    setMyLga(me?.local_government_area || '');
    setMyLgaNormalized(normalizeLga(me?.lga_normalized || me?.local_government_area || ''));

    let savedMode = null;
    try {
      savedMode = await AsyncStorage.getItem(locationModeStorageKey(userId));
    } catch (e) {}

    if (savedMode === 'address' || savedMode === 'lga') {
      setLocationMatchMode(savedMode);
    } else if (me?.address && hasValidCoords(lat, lng)) {
      setLocationMatchMode('address');
    } else if (me?.local_government_area) {
      setLocationMatchMode('lga');
    }
  }, [setLocationMatchMode]);

  const handleUseCurrentLocationFromHome = useCallback(async (onSuccess) => {
    if (!currentUser?.id) return;
    setFetchingCurrentLocation(true);
    try {
      const res = await requestAndFetchLocation();
      
      const lat = res?.lat != null ? Number(res.lat) : null;
      const lng = res?.lng != null ? Number(res.lng) : null;

      if (!res?.granted) {
        Alert.alert(
          'Location Permission Required',
          'Please enable location permissions in your phone settings to automatically discover artisans in your area.'
        );
        return;
      }

      if (!hasValidCoords(lat, lng)) {
        Alert.alert(
          'Location Unavailable',
          'Could not get an accurate GPS signal. Please check that Location / GPS is turned on in your device and try again.'
        );
        return;
      }

      const payload = {
        address: res.address || myAddress || null,
        latitude: lat,
        longitude: lng,
        location_updated_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase.from('profiles').update(payload).eq('id', currentUser.id);
      if (error) throw error;

      setMyAddress(payload.address || '');
      setMyLocation({ lat, lng });
      setLocationMatchMode('address');
      setLocationMenuVisible(false);
      AsyncStorage.setItem(locationModeStorageKey(currentUser.id), 'address').catch(() => {});

      loadProviders(currentUser.id, null, { force: true });
      if (typeof onSuccess === 'function') onSuccess();
    } catch (err) {
      console.error('handleUseCurrentLocationFromHome error', err);
      Alert.alert('Location Error', 'Unable to retrieve location. Please check your connection and GPS.');
    } finally {
      setFetchingCurrentLocation(false);
    }
  }, [currentUser?.id, myAddress, loadProviders, setFetchingCurrentLocation, setLocationMatchMode, setLocationMenuVisible]);

  const initHome = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigation.replace('Login');
        return;
      }

      setCurrentUser(user);

      await loadMyProfileLocation(user.id);
      setHeaderLoaded(true);

      setProvidersLoading(true);
      await Promise.all([
        loadProviders(user.id, null, { force: true }),
        loadActiveBooking(user.id, { force: true }),
        loadActiveProviderBooking(user.id, { force: true }),
        updateBadges(user.id, { force: true }),
      ]);
    } catch (e) {
      console.error('initHome error:', e);
    } finally {
      setProvidersLoading(false);
    }
  }, [navigation, loadMyProfileLocation, loadProviders, loadActiveBooking, loadActiveProviderBooking, updateBadges]);

  useEffect(() => {
    initHome();
  }, [initHome]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const awaySince = lastLeftHomeAtRef.current;
      const shouldRefresh = awaySince == null || Date.now() - awaySince >= HOME_REFRESH_INTERVAL_MS;

      if (currentUser?.id) {
        loadMyProfileLocation(currentUser.id);
        if (shouldRefresh) {
          Promise.all([
            loadProviders(currentUser.id),
            loadActiveBooking(currentUser.id),
            loadActiveProviderBooking(currentUser.id),
            updateBadges(currentUser.id),
          ]);
        }
      }

      return () => {
        alive = false;
        lastLeftHomeAtRef.current = Date.now();
      };
    }, [currentUser?.id, loadMyProfileLocation, loadProviders, loadActiveBooking, loadActiveProviderBooking, updateBadges])
  );

  useEffect(() => {
    if (!route?.params?.refreshHome || !currentUser?.id) return;
    loadMyProfileLocation(currentUser.id);
    Promise.all([
      loadProviders(currentUser.id, null, { force: true }),
      loadActiveBooking(currentUser.id, { force: true }),
      loadActiveProviderBooking(currentUser.id, { force: true }),
      updateBadges(currentUser.id, { force: true }),
    ]);
    navigation.setParams({ refreshHome: undefined });
  }, [
    route?.params?.refreshHome,
    currentUser?.id,
    loadMyProfileLocation,
    loadProviders,
    loadActiveBooking,
    loadActiveProviderBooking,
    updateBadges,
    navigation,
  ]);

  const isProfileComplete = useMemo(() => {
    return !!(myCountry && myState && myLga) || hasValidCoords(myLocation?.lat, myLocation?.lng);
  }, [myCountry, myState, myLga, myLocation]);

  useEffect(() => {
    if (!headerLoaded) return;
    setShowMandatoryProfileModal(!isProfileComplete && isConnected);
  }, [headerLoaded, isProfileComplete, isConnected, setShowMandatoryProfileModal]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = !!state.isConnected;
      setIsConnected(online);
      if (currentUser?.id) {
        setProviderOnlineStatus?.(currentUser.id, online);
      }
    });
    return () => unsubscribe();
  }, [currentUser?.id, setProviderOnlineStatus]);

  useEffect(() => {
    if (!currentUser?.id) return;
    const heartbeat = setInterval(() => {
      supabase.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', currentUser.id);
    }, 30000);
    return () => clearInterval(heartbeat);
  }, [currentUser?.id]);

  useEffect(() => {
    promoAutoScrollRef.current = setInterval(() => {
      promoScrollRef.current?.flip?.();
    }, 8000);
    return () => clearInterval(promoAutoScrollRef.current);
  }, []);

  const onRefresh = useCallback(async () => {
    if (!currentUser?.id) return;
    setRefreshing(true);
    try {
      await Promise.all([
        loadProviders(currentUser.id, null, { force: true }),
        loadActiveBooking(currentUser.id, { force: true }),
        loadActiveProviderBooking(currentUser.id, { force: true }),
        updateBadges(currentUser.id, { force: true }),
      ]);
    } catch {
      Alert.alert('Error', 'Failed to refresh');
    } finally {
      setRefreshing(false);
    }
  }, [currentUser?.id, loadProviders, loadActiveBooking, loadActiveProviderBooking, updateBadges, setRefreshing]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return 'Good Morning,';
    if (hour >= 12 && hour < 17) return 'Good Afternoon,';
    if (hour >= 17 && hour < 21) return 'Good Evening,';
    return 'Good Night,';
  };

  const providersWithDistance = useMemo(() => {
    return (providers || []).map((p) => ({
      ...p,
      distanceMeters: calculateDistance(myLocation?.lat, myLocation?.lng, p.latitude, p.longitude),
    }));
  }, [providers, myLocation?.lat, myLocation?.lng]);

  const tabFilteredProviders = useMemo(() => {
    if (nearbyTab === 'contacts') {
      let contactRows = (contacts || []).map((c) => ({
        ...c,
        distanceMeters: calculateDistance(myLocation?.lat, myLocation?.lng, c.latitude, c.longitude),
      }));

      if (topSearchQuery.trim()) {
        const q = topSearchQuery.toLowerCase();
        contactRows = contactRows.filter(
          (p) =>
            p.full_name?.toLowerCase().includes(q) ||
            p.profession?.toLowerCase().includes(q)
        );
      }

      return [...contactRows].sort((a, b) => {
        const aOnline = isProviderOnline(a);
        const bOnline = isProviderOnline(b);
        if (aOnline !== bOnline) return aOnline ? -1 : 1;
        return (a.distanceMeters || Infinity) - (b.distanceMeters || Infinity);
      });
    }

    let filtered = providersWithDistance;

    if (locationMatchMode === 'address') {
      if (myLocation?.lat != null && myLocation?.lng != null) {
        filtered = providersWithDistance
          .filter((p) => typeof p.distanceMeters === 'number' && p.distanceMeters <= ADDRESS_RADIUS_METERS)
          .sort((a, b) => (a.distanceMeters || Infinity) - (b.distanceMeters || Infinity));
      } else {
        filtered = [];
      }
    } else if (locationMatchMode === 'lga') {
      const baseCountry = (myCountry || '').trim().toLowerCase();
      const baseState = (myState || '').trim().toLowerCase();
      const baseLga = normalizeLga(myLgaNormalized || myLga);

      if (baseCountry && baseState && baseLga) {
        filtered = providersWithDistance.filter((p) => {
          const pCountry = (p.country || '').trim().toLowerCase();
          const pState = (p.state || '').trim().toLowerCase();
          const pLga = normalizeLga(p.lga_normalized || p.local_government_area);
          return pCountry === baseCountry && pState === baseState && pLga === baseLga;
        });
      } else {
        filtered = [];
      }
    }

    if (topSearchQuery.trim()) {
      const q = topSearchQuery.toLowerCase();
      filtered = filtered.filter(
        (p) =>
          p.full_name?.toLowerCase().includes(q) ||
          p.profession?.toLowerCase().includes(q) ||
          p.address?.toLowerCase().includes(q)
      );
    }

    if (selectedCategoryFilter) {
      filtered = filtered.filter((p) => p.profession === selectedCategoryFilter.profession);
    }

    const sorted = [...filtered].sort((a, b) => {
      const aOnline = isProviderOnline(a);
      const bOnline = isProviderOnline(b);
      if (aOnline !== bOnline) return aOnline ? -1 : 1;
      return (a.distanceMeters || Infinity) - (b.distanceMeters || Infinity);
    });

    return nearbyTab === 'online' ? sorted.filter((p) => isProviderOnline(p)) : sorted;
  }, [nearbyTab, contacts, providersWithDistance, locationMatchMode, myLocation, myCountry, myState, myLga, myLgaNormalized, topSearchQuery, selectedCategoryFilter]);

  const { availableCategories, categoryCounts } = useMemo(() => {
    const counts = {};
    const professions = new Set();

    (providers || []).forEach((p) => {
      if (p.profession) {
        counts[p.profession] = (counts[p.profession] || 0) + 1;
        professions.add(p.profession);
      }
    });

    const available = STANDARD_CATEGORIES.filter((cat) => professions.has(cat.profession));

    (providers || []).forEach((p) => {
      if (
        p.profession &&
        typeof p.profession === 'string' &&
        !STANDARD_CATEGORIES.find((sc) => sc.profession === p.profession) &&
        !available.find((a) => a.profession === p.profession)
      ) {
        available.push({
          id: String(p.profession).toLowerCase().replace(/\s+/g, '-'),
          label: p.profession,
          icon: 'business',
          profession: p.profession,
        });
      }
    });

    return { availableCategories: available, categoryCounts: counts };
  }, [providers]);

  const openBookingSheet = useCallback((provider, initialDescription = '') => {
    if (blockIfActiveBooking()) return;

    if (!myAddress) {
      pendingHireProviderRef.current = { provider, initialDescription };
      setManualAddressInput('');
      setHireAddressSheetVisible(true);
      return;
    }

    setBookingTarget(provider);
    setBookingDescription(initialDescription);
    setBookingSheetVisible(true);
  }, [blockIfActiveBooking, myAddress, setManualAddressInput, setHireAddressSheetVisible, setBookingTarget, setBookingDescription, setBookingSheetVisible]);

  const closeBookingSheet = useCallback(() => {
    setBookingSheetVisible(false);
    setBookingTarget(null);
    setBookingDescription('');
  }, [setBookingSheetVisible, setBookingTarget, setBookingDescription]);

  const continuePendingHire = useCallback(() => {
    const pending = pendingHireProviderRef.current;
    pendingHireProviderRef.current = null;
    setHireAddressSheetVisible(false);
    if (!pending || blockIfActiveBooking()) return;
    setBookingTarget(pending.provider);
    setBookingDescription(pending.initialDescription || '');
    setTimeout(() => {
      setBookingSheetVisible(true);
    }, 0);
  }, [blockIfActiveBooking, setHireAddressSheetVisible, setBookingTarget, setBookingDescription, setBookingSheetVisible]);

  const closeHireAddressSheet = useCallback(() => {
    setHireAddressSheetVisible(false);
    setManualAddressInput('');
    pendingHireProviderRef.current = null;
  }, [setHireAddressSheetVisible, setManualAddressInput]);

  const handleSaveManualAddress = useCallback(async () => {
    if (!currentUser?.id) return;
    const trimmed = manualAddressInput.trim();
    if (!trimmed) {
      Alert.alert('Address required', 'Please enter your address to continue.');
      return;
    }

    try {
      const { error } = await supabase
        .from('profiles')
        .update({ address: trimmed, updated_at: new Date().toISOString() })
        .eq('id', currentUser.id);

      if (error) throw error;
      setMyAddress(trimmed);
      setManualAddressInput('');
      continuePendingHire();
    } catch (err) {
      console.error('handleSaveManualAddress error', err);
      Alert.alert('Error', 'Failed to save your address.');
    }
  }, [currentUser?.id, manualAddressInput, setManualAddressInput, continuePendingHire]);

  const handleUseCurrentLocationFromHireSheet = useCallback(() => {
    pendingLocationSuccessRef.current = continuePendingHire;
    setHireAddressSheetVisible(false);
    setShowLocationDisclosure(true);
  }, [continuePendingHire, setHireAddressSheetVisible, setShowLocationDisclosure]);

  const handleHireSingleProvider = useCallback(() => {
    if (!currentUser?.id || !bookingTarget) {
      Alert.alert('Error', 'Provider missing.');
      return;
    }

    setSearchRequestDescription(bookingDescription || null);
    setSearchCandidates([bookingTarget]);
    closeBookingSheet();

    setTimeout(() => {
      setSearchSheetVisible(true);
    }, 0);
  }, [currentUser?.id, bookingTarget, bookingDescription, setSearchRequestDescription, setSearchCandidates, closeBookingSheet, setSearchSheetVisible]);

  const handlePublicTradeSearch = useCallback(() => {
    if (!currentUser?.id || !bookingTarget) {
      Alert.alert('Error', 'Provider details missing.');
      return;
    }

    const tradeName = (bookingTarget.profession || 'Electrician').trim().toLowerCase();

    const allMatchingProviders = (providers || []).filter(
      (p) =>
        p.id !== currentUser.id &&
        p.is_available === true &&
        p.profession?.trim()?.toLowerCase() === tradeName
    );

    const candidates = allMatchingProviders.length > 0 ? allMatchingProviders : [bookingTarget];

    setPublicCandidates(candidates);
    setSearchRequestDescription(bookingDescription || null);
    closeBookingSheet();

    setTimeout(() => {
      setPublicSearchVisible(true);
    }, 0);
  }, [currentUser?.id, bookingTarget, bookingDescription, providers, closeBookingSheet, setSearchRequestDescription]);

  const handleSearchAccepted = useCallback(
    (booking) => {
      setSearchSheetVisible(false);
      setSearchCandidates([]);
      navigation.navigate('MyRequests', { booking });

      if (currentUser?.id) {
        loadProviders(currentUser.id, null, { force: true });
        loadActiveBooking(currentUser.id, { force: true });
        loadActiveProviderBooking(currentUser.id, { force: true });
        updateBadges(currentUser.id, { force: true });
      }
    },
    [currentUser?.id, loadProviders, loadActiveBooking, loadActiveProviderBooking, updateBadges, navigation, setSearchSheetVisible, setSearchCandidates]
  );

  const handleSearchCancel = useCallback(() => {
    setSearchSheetVisible(false);
    setSearchCandidates([]);
  }, [setSearchSheetVisible, setSearchCandidates]);

  const handlePromoAction = useCallback((action) => {
    if (action === 'browse') {
      setShowCategoriesModal(true);
    } else if (action === 'ai_chat') {
      setShowAiChatModal(true);
    }
  }, [setShowCategoriesModal]);


const syncPhoneContacts = useCallback(
  async () => {
    if (!currentUser?.id) return;

    try {
      // 1. Check existing permission status first
      let { status, canAskAgain } = await Contacts.getPermissionsAsync();

      // 2. Request if not granted yet
      if (status !== 'granted') {
        const res = await Contacts.requestPermissionsAsync();
        status = res.status;
        canAskAgain = res.canAskAgain;
      }

      // 3. Handle persistent denial
      if (status !== 'granted') {
        contactsFetchedRef.current = false; // Reset so user can retry
        // Clear saved consent so the disclosure is shown again next time
        AsyncStorage.removeItem(contactConsentStorageKey(currentUser.id)).catch(() => {});
        if (!canAskAgain) {
          Alert.alert(
            'Permission Blocked',
            'Contacts access is disabled in your phone settings. Please tap "Open Settings" and enable Contacts permission for FastMe.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: () => Linking.openSettings() },
            ]
          );
        } else {
          Alert.alert(
            'Contacts Permission Needed',
            'Allow access to your contacts so FastMe can show you which of them are already on the app.'
          );
        }
        return;
      }

      // 4. Fetch contacts once OS permission is active
      const { data } = await Contacts.getContactsAsync({
        fields: [Contacts.Fields.PhoneNumbers],
        pageSize: 2000,
        pageOffset: 0,
      });

      if (!data || !Array.isArray(data)) {
        contactsFetchedRef.current = false;
        return;
      }

      // Extract and sanitize phone numbers (digits only)
      const phoneNumbers = data
        .flatMap((c) => c.phoneNumbers || [])
        .map((p) => (p.number ? p.number.replace(/[\s\-\(\)]/g, '') : ''))
        .filter(Boolean);

      if (phoneNumbers.length === 0) {
        contactsFetchedRef.current = true;
        return;
      }

      await loadRegisteredContacts(currentUser.id, phoneNumbers);
      contactsFetchedRef.current = true;
    } catch (err) {
      contactsFetchedRef.current = false; // Allow retry on failure
      console.error('syncPhoneContacts error:', err);
      Alert.alert('Error', 'Could not read your contacts. Please try again.');
    }
  },
  [currentUser?.id, loadRegisteredContacts]
);

const handlePressContactsTab = useCallback(async () => {
  setNearbyTab('contacts');
  setVisibleCount(PAGE_SIZE);

  try {
    const user = currentUser?.id 
      ? currentUser 
      : (await supabase.auth.getUser()).data.user;

    if (!user?.id) {
      // If user isn't logged in, show the modal directly anyway or handle as needed
      setShowContactDisclosure(true);
      return;
    }

    const consent = await AsyncStorage.getItem(contactConsentStorageKey(user.id));
    const { status } = await Contacts.getPermissionsAsync();

    if (consent === 'granted' && status === 'granted') {
      if (!contactsFetchedRef.current || (contacts && contacts.length === 0)) {
        syncPhoneContacts();
      }
      return;
    }

    setShowContactDisclosure(true);
  } catch (err) {
    setShowContactDisclosure(true);
  }
}, [currentUser, contacts, setNearbyTab, setVisibleCount, syncPhoneContacts]);


const handleAgreeContactDisclosure = useCallback(async () => {
  try {
    const userId =
      currentUser?.id ??
      (await supabase.auth.getUser()).data.user?.id;

    if (!userId) {
      setShowContactDisclosure(false);
      Alert.alert('Login required', 'Please log in first.');
      return;
    }

    // Request device contacts permission after the user agrees
    // to the in-app disclosure.
    const permission = await Contacts.requestPermissionsAsync();

    if (permission.status !== 'granted') {
      setShowContactDisclosure(false);
      setNearbyTab('active');

      Alert.alert(
        'Contacts permission denied',
        'You can continue using FastMe without connecting your contacts.'
      );
      return;
    }

    // Save consent only after device permission is granted.
    await AsyncStorage.setItem(
      contactConsentStorageKey(userId),
      'granted'
    );

    setShowContactDisclosure(false);

    // Sync only after both approvals.
    await syncPhoneContacts();
  } catch (error) {
    console.error('handleAgreeContactDisclosure error:', error);

    Alert.alert(
      'Error',
      'Could not connect your contacts. Please try again.'
    );
  }
}, [currentUser?.id, syncPhoneContacts, setNearbyTab]);


  const handleDeclineContactDisclosure = useCallback(() => {
    setShowContactDisclosure(false);
    setNearbyTab('active');
  }, [setNearbyTab]);

  const handlePressConnect = useCallback(async (provider, { isPending, isAccepted }) => {
    if (!currentUser?.id) return;
    if (isPending || isAccepted) {
      openCancelBookingPopup(provider);
      return;
    }

    openBookingSheet(provider);
  }, [currentUser?.id, openCancelBookingPopup, openBookingSheet]);

  const handlePressCard = useCallback((provider) => {
    setSelectedProfile(provider);
    setShowQuickProfile(true);
  }, [setSelectedProfile, setShowQuickProfile]);

  const fullUserName =
    currentUser?.user_metadata?.full_name?.trim() ||
    currentUser?.email?.split('@')[0] ||
    'User';
  const userName = fullUserName.split(' ')[0];

  const avatarUri =
    profileAvatarUri ||
    currentUser?.user_metadata?.avatar_url ||
    `https://ui-avatars.com/api/?name=${encodeURIComponent(fullUserName)}`;

  const headerLocationLabel =
    locationMatchMode === 'lga'
      ? myLga || 'Discover Providers'
      : myAddress || 'Discover Providers';

  const myRequestsBadge =
    activeBooking && (activeBooking.status === 'pending' || activeBooking.status === 'accepted') ? 1 : 0;

  if (!headerLoaded && !currentUser) {
    return (
      <SafeAreaViewContext style={styles.container}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.surface} />
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      </SafeAreaViewContext>
    );
  }

  return (
    <SafeAreaViewContext style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.surface} />

      {/* 1. TOP HEADER */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.profileBtn}
          onPress={() =>
            navigation?.navigate('Profile', {
              screen: 'UserProfile',
              params: { userId: currentUser?.id },
            })
          }
        >
          <View style={{ position: 'relative', width: 60, height: 60 }}>
            <Image source={{ uri: avatarUri }} style={styles.profileAvatar} />
          </View>
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <View style={styles.greetingRow}>
            <Text style={styles.goodMorningText}>{getGreeting()}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={styles.userNameText}>{userName}</Text>
              {isUserVerified && (
                <VerifiedBadge isVerified={true} badgeSize={18} style={{ marginLeft: 5 }} />
              )}
            </View>
          </View>

          <View style={{ position: 'relative' }}>
            <TouchableOpacity style={styles.locationRow} onPress={() => setLocationMenuVisible((v) => !v)}>
              <View style={styles.locationIcon}>
                <Icon name="location-on" size={16} color={colors.primary} />
                <Text style={styles.locationText} numberOfLines={1}>
                  {headerLocationLabel}
                </Text>
                <Icon name={locationMenuVisible ? 'keyboard-arrow-up' : 'keyboard-arrow-down'} size={16} color={colors.primary} />
              </View>
            </TouchableOpacity>

            {locationMenuVisible && (
              <View style={styles.locationDropdown}>
                <TouchableOpacity
                  style={styles.locationDropdownItem}
                  onPress={() => {
                    setLocationMatchMode('address');
                    setLocationMenuVisible(false);
                    if (currentUser?.id) {
                      AsyncStorage.setItem(locationModeStorageKey(currentUser.id), 'address').catch(() => {});
                    }
                  }}
                >
                  <Text style={styles.locationDropdownText}>{myAddress || 'Saved Address'}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.useCurrentLocationBtn}
                  disabled={fetchingCurrentLocation}
                  onPress={() => {
                    pendingLocationSuccessRef.current = null;
                    setLocationMenuVisible(false);
                    setShowLocationDisclosure(true);
                  }}
                >
                  {fetchingCurrentLocation ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Icon name="my-location" size={14} color={colors.primary} />
                  )}
                  <Text style={styles.useCurrentLocationText}>
                    {fetchingCurrentLocation ? 'Fetching location...' : 'Use my current location'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.locationDropdownItem}
                  onPress={() => {
                    setLocationMatchMode('lga');
                    setLocationMenuVisible(false);
                    if (currentUser?.id) {
                      AsyncStorage.setItem(locationModeStorageKey(currentUser.id), 'lga').catch(() => {});
                    }
                  }}
                >
                  <Text style={styles.locationDropdownText}>{myLga || 'Saved LGA'}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.locationDropdownItem, { borderBottomWidth: 0 }]}
                  onPress={() => {
                    setLocationMenuVisible(false);
                    navigation.navigate('CompleteProfile');
                  }}
                >
                  <Text style={[styles.locationDropdownText, { color: colors.primary, fontWeight: '700' }]}>
                    Edit Country / State / LGA
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('MyRequests')}>
            <Icon name="assignment" size={22} color={colors.text} />
            {myRequestsBadge > 0 && (
              <View style={styles.smallBadge}>
                <Text style={styles.smallBadgeText}>1</Text>
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('ReceivedRequests')}>
            <Icon name="move-to-inbox" size={22} color={colors.text} />
            {requestBadge > 0 && (
              <View style={styles.smallBadge}>
                <Text style={styles.smallBadgeText}>{requestBadge > 99 ? '99+' : requestBadge}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <IncomingRequestBanner
        currentUserId={currentUser?.id}
        navigation={navigation}
        onAccepted={handleRequestResolved}
        onRejected={handleRequestResolved}
      />

      {/* 2. BODY CONTENT */}
      {providersLoading && tabFilteredProviders.length === 0 ? (
        <View style={{ flex: 1, paddingVertical: 40, alignItems: 'center' }}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={{ marginTop: 12, color: colors.textSecondary, fontSize: 13 }}>
            Finding nearby providers...
          </Text>
        </View>
      ) : (
        <ProviderGridList
          providers={tabFilteredProviders.slice(0, visibleCount)}
          styles={styles}
          colors={colors}
          formatDistance={formatDistance}
          isProviderOnline={isProviderOnline}
          onPressCard={handlePressCard}
          onPressConnect={handlePressConnect}
          ListHeaderComponent={
            <HomeListHeader
              styles={styles}
              colors={colors}
              isUploadingPost={isUploadingPost}
              uploadProgress={uploadProgress}
              uploadError={uploadError}
              topSearchQuery={topSearchQuery}
              setTopSearchQuery={setTopSearchQuery}
              promoScrollRef={promoScrollRef}
              handlePromoAction={handlePromoAction}
              availableCategories={availableCategories}
              selectedCategoryFilter={selectedCategoryFilter}
              categoryCounts={categoryCounts}
              setSelectedCategoryFilter={setSelectedCategoryFilter}
              setShowCategoriesModal={setShowCategoriesModal}
              nearbyTab={nearbyTab}
              setNearbyTab={setNearbyTab}
              setVisibleCount={setVisibleCount}
              handlePressContactsTab={handlePressContactsTab}
              contactsLoading={contactsLoading}
            />
          }
          ListFooterComponent={
            <HomeListFooter
              styles={styles}
              visibleCount={visibleCount}
              totalCount={tabFilteredProviders.length}
              setVisibleCount={setVisibleCount}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Icon name="explore" size={48} color={colors.textMuted} />
              {nearbyTab === 'contacts' ? (
                <>
                  <Text style={styles.emptyText}>
                    {contactsLoading ? 'Checking your contacts…' : 'No contacts on FastMe yet'}
                  </Text>
                  <Text style={styles.emptySubtext}>
                    {contactsLoading
                      ? 'This only takes a moment.'
                      : "None of your saved contacts have a FastMe account yet. Invite them to join!"}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.emptyText}>No providers found nearby</Text>
                  <Text style={styles.emptySubtext}>
                    No providers are available within 500M of this address. Tap “Address” to search your LGA instead.
                  </Text>
                </>
              )}
            </View>
          }
          refreshing={refreshing}
          onRefresh={onRefresh}
        />
      )}

      {/* Location Disclosure Modal */}
      <Modal
        visible={showLocationDisclosure}
        transparent
        animationType="slide"
        onRequestClose={() => setShowLocationDisclosure(false)}
      >
        <View style={styles.locationSheetOverlay}>
          <View style={[styles.locationSheetContainer, { backgroundColor: colors.surface }]}>
            <TouchableOpacity
              style={[styles.locationSheetCloseBtn, { backgroundColor: colors.surfaceSecondary }]}
              onPress={() => {
                setShowLocationDisclosure(false);
                pendingLocationSuccessRef.current = null;
                if (pendingHireProviderRef.current) {
                  setHireAddressSheetVisible(true);
                }
              }}
            >
              <Icon name="close" size={18} color={colors.text} />
            </TouchableOpacity>

            <View style={[styles.locationIllustrationCircle, { backgroundColor: colors.primaryLight }]}>
              <Icon name="location-on" size={44} color={colors.primary} />
            </View>

            <Text style={[styles.locationSheetTitle, { color: colors.text }]}>Allow location access</Text>
            <Text style={[styles.locationSheetSubtitle, { color: colors.textMuted }]}>
              Fastme Customer needs your location to find and book nearby artisans in your area
            </Text>

            <TouchableOpacity
              style={[styles.allowLocationBtn, { backgroundColor: colors.primary }]}
              onPress={() => {
                setShowLocationDisclosure(false);
                const cb = pendingLocationSuccessRef.current;
                pendingLocationSuccessRef.current = null;
                setTimeout(() => {
                  handleUseCurrentLocationFromHome(typeof cb === 'function' ? cb : null);
                }, 300);
              }}
            >
              <Text style={styles.allowLocationBtnText}>Allow location access</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.maybeLaterBtn, { backgroundColor: colors.surfaceSecondary }]}
              onPress={() => {
                setShowLocationDisclosure(false);
                pendingLocationSuccessRef.current = null;
                if (pendingHireProviderRef.current) {
                  setHireAddressSheetVisible(true);
                }
              }}
            >
              <Text style={[styles.maybeLaterBtnText, { color: colors.text }]}>Maybe later</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Contact Prominent Disclosure Modal */}
      <ContactDisclosureModal
        visible={showContactDisclosure}
        onAgree={handleAgreeContactDisclosure}
        onDecline={handleDeclineContactDisclosure}
      />

      {/* Booking Sheet */}
      <BookingSheet
        visible={bookingSheetVisible}
        bookingTarget={bookingTarget}
        bookingDescription={bookingDescription}
        onDescriptionChange={setBookingDescription}
        onHireSingle={handleHireSingleProvider}
        onPublicSearch={handlePublicTradeSearch}
        onClose={closeBookingSheet}
      />

      <HireAddressSheet
        visible={hireAddressSheetVisible}
        value={manualAddressInput}
        onChangeText={setManualAddressInput}
        onUseCurrentLocation={handleUseCurrentLocationFromHireSheet}
        fetchingCurrentLocation={fetchingCurrentLocation}
        onSave={handleSaveManualAddress}
        onClose={closeHireAddressSheet}
      />

      {/* 1. Single Provider Direct Connection Sheet */}
      <ProviderSearchSheet
        visible={searchSheetVisible}
        candidates={searchCandidates}
        userId={currentUser?.id}
        location={myLocation}
        locationAddress={myAddress}
        description={searchRequestDescription}
        sendBookingRequest={sendBookingRequest}
        cancelBookingRequest={cancelBookingRequest}
        inFlightBookingRef={inFlightBookingRef}
        cancelBookingForUser={cancelBookingForUser}
        onAccepted={handleSearchAccepted}
        onCancel={handleSearchCancel}
      />

      {/* 2. Public Multi-Provider Broadcast Search */}
      <SearchElectricianSheet
        visible={publicSearchVisible}
        candidates={publicCandidates}
        userId={currentUser?.id}
        location={myLocation}
        locationAddress={myAddress}
        description={searchRequestDescription}
        profession={publicCandidates[0]?.profession || bookingTarget?.profession || 'Artisan'}
        sendBookingRequest={sendBookingRequest}
        cancelBookingRequest={cancelBookingRequest}
        onAccepted={(data) => {
          setPublicSearchVisible(false);
          setPublicCandidates([]);
          navigation.navigate('MyRequests', { booking: data?.booking });
        }}
        onCancel={() => {
          setPublicSearchVisible(false);
          setPublicCandidates([]);
        }}
      />

      <CategoriesModal
        visible={showCategoriesModal}
        onClose={() => setShowCategoriesModal(false)}
        allCategories={availableCategories}
        onSelectCategory={(category) => setSelectedCategoryFilter(category)}
        categoryCounts={categoryCounts}
      />

      {/* Fastme AI Chat Modal */}
      <FastmeAIChatModal
        visible={showAiChatModal}
        onClose={() => setShowAiChatModal(false)}
        availableProviders={providers}
        navigation={navigation}
        onSelectProvider={(provider, issueDesc) => {
          setShowAiChatModal(false);
          openBookingSheet(provider, issueDesc);
        }}
        onSearchTrade={({ profession, description }) => {
          setShowAiChatModal(false);
          if (blockIfActiveBooking()) return;

          if (!myAddress) {
            Alert.alert(
              'Address needed',
              'Please set your address first so we can find providers near you.'
            );
            return;
          }

          const tradeName = (profession || '').trim().toLowerCase();
          const candidates = (providers || []).filter(
            (p) =>
              p.id !== currentUser?.id &&
              isProviderOnline(p) &&
              (p.profession || '').trim().toLowerCase() === tradeName
          );

          const resolvedCandidates =
            candidates.length > 0
              ? candidates
              : (providers || []).filter((p) =>
                  (p.profession || '').toLowerCase().includes(tradeName)
                );

          setPublicCandidates(resolvedCandidates);
          setSearchRequestDescription(description || null);
          setPublicSearchVisible(true);
        }}
      />

      {/* Cancel Booking Modal */}
      <CancelBookingRequestModal
        visible={cancelBookingVisible}
        booking={bookingToCancel}
        loading={cancelBookingLoading}
        onCancel={() => {
          if (!cancelBookingLoading) {
            setCancelBookingVisible(false);
            setBookingToCancel(null);
          }
        }}
        onConfirm={confirmCancelBooking}
      />

      {/* Quick Profile Modal */}
      <Modal visible={showQuickProfile} transparent animationType="fade">
        <View style={styles.quickProfileOverlay}>
          <View style={styles.quickProfileContainer}>
            <TouchableOpacity style={styles.quickProfileClose} onPress={() => setShowQuickProfile(false)}>
              <Icon name="close" size={20} color={colors.text} />
            </TouchableOpacity>

            {selectedProfile && (
              <>
                <View style={styles.profileImageWrapper}>
                  <Image
                    source={{
                      uri:
                        selectedProfile.avatar_url ||
                        `https://ui-avatars.com/api/?name=${encodeURIComponent(selectedProfile.full_name)}`,
                    }}
                    style={styles.quickProfileAvatar}
                  />
                </View>

                <View style={styles.quickProfileNameRow}>
                  <Text style={styles.quickProfileName}>{selectedProfile.full_name}</Text>
                  <VerifiedBadge isVerified={selectedProfile.is_verified} badgeSize={18} />
                </View>
                <Text style={styles.quickProfileProfession}>{selectedProfile.profession || 'Verified Expert'}</Text>

                <View style={styles.quickStats}>
                  <View style={styles.statItem}>
                    <Text style={styles.statValue}>
                      ★ {selectedProfile.rating_avg ? selectedProfile.rating_avg.toFixed(1) : selectedProfile.rating?.toFixed?.(1) || '—'}
                    </Text>
                    <Text style={styles.statLabel}>
                      {selectedProfile.rating_count ? `${selectedProfile.rating_count} ratings` : 'No ratings'}
                    </Text>
                  </View>
                  <View style={styles.divider} />
                  <View style={styles.statItem}>
                    <Text style={styles.statValue}>{selectedProfile.jobs_completed || 0}</Text>
                    <Text style={styles.statLabel}>Jobs done</Text>
                  </View>
                  <View style={styles.divider} />
                  <View style={styles.statItem}>
                    <Text style={styles.statValue}>{formatDistance(selectedProfile.distanceMeters)}</Text>
                    <Text style={styles.statLabel}>Distance</Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.quickActionBtn}
                  onPress={() => {
                    if (!requireVerifiedUser()) return;
                    navigation.navigate('Chat', {
                      screen: 'ChatScreen',
                      params: {
                        with: selectedProfile.id,
                        name: selectedProfile.full_name,
                      },
                    });
                    setShowQuickProfile(false);
                  }}
                >
                  <Text style={styles.quickActionBtnText}> Chat Now </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.quickActionBtnSecondary}
                  onPress={() => {
                    navigation?.navigate('Profile', {
                      screen: 'UserProfile',
                      params: { userId: selectedProfile.id },
                    });
                    setShowQuickProfile(false);
                  }}
                >
                  <Text style={styles.quickActionBtnSecondaryText}>View Profile</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Mandatory Complete Profile Modal */}
      <Modal
        visible={showMandatoryProfileModal}
        transparent
        animationType="fade"
        onRequestClose={() => {}}
      >
        <View style={styles.mandatoryProfileOverlay}>
          <View style={styles.mandatoryProfileCard}>
            <Icon name="location-off" size={40} color={colors.primary} />
            <Text style={styles.mandatoryProfileTitle}>Complete Your Profile</Text>
            <Text style={styles.mandatoryProfileText}>
              Add your country, state and LGA so we can match you with providers in your area. This only takes a minute.
            </Text>
            <TouchableOpacity
              style={styles.mandatoryProfileBtn}
              onPress={() => navigation.navigate('CompleteProfile')}
            >
              <Text style={styles.mandatoryProfileBtnText}>Complete Profile</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.mandatoryProfileSecondaryBtn}
              disabled={fetchingCurrentLocation}
              onPress={() => {
                pendingLocationSuccessRef.current = null;
                setShowLocationDisclosure(true);
              }}
            >
              {fetchingCurrentLocation ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Text style={styles.mandatoryProfileSecondaryBtnText}>Use my current location instead</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaViewContext>
  );
}

const createStyles = (colors, isDark) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 12, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  profileBtn: { padding: 2, marginRight: 8 },
  profileAvatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.surfaceSecondary, borderWidth: 2, borderColor: '#FF1493' },
  headerCenter: { flex: 1, paddingHorizontal: 12 },
  greetingRow: { marginBottom: 3 },
  goodMorningText: { fontSize: 13, fontWeight: '400', color: colors.text, marginBottom: 1 },
  userNameText: { fontSize: 26, fontWeight: '700', color: '#FF1493', marginBottom: 3 },
  locationRow: { flexDirection: 'row' },
  locationIcon: { flexDirection: 'row', alignItems: 'center' },
  locationText: { fontSize: 13, color: colors.textSecondary, fontWeight: '500', marginLeft: 4, marginRight: 2 },
  locationDropdown: { position: 'absolute', top: 28, left: 0, minWidth: 240, backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 5, zIndex: 999 },
  locationDropdownItem: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  locationDropdownText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  iconBtn: { paddingHorizontal: 8, paddingVertical: 6, alignItems: 'center', justifyContent: 'center' },
  smallBadge: { position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center' },
  smallBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  badge: { position: 'absolute', top: 0, right: 0, backgroundColor: colors.primary, borderRadius: 10, minWidth: 18, height: 18, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 5 },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  topSearchContainer: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  searchInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 8,
    backgroundColor: colors.surfaceSecondary || (isDark ? '#1E293B' : '#F8FAFC'),
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.text,
    padding: 0,
  },
  promoCarouselWrapper: { 
    marginTop: 4, 
    marginBottom: 12,
    width: '100%',
  },
  promoBanner: { 
    backgroundColor: isDark ? '#1F1424' : '#FFF0F7', 
    marginHorizontal: 0,
    borderRadius: 0,
    paddingVertical: 14,
    paddingHorizontal: 16, 
    flexDirection: 'row', 
    alignItems: 'center', 
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: isDark ? '#3D1C36' : '#FCE7F3',
    shadowColor: '#FF1493', 
    shadowOffset: { width: 0, height: 4 }, 
    shadowOpacity: isDark ? 0.25 : 0.08, 
    shadowRadius: 8, 
    elevation: 3,
    overflow: 'hidden',
  },
  promoContent: { 
    flex: 1, 
    paddingRight: 12, 
    justifyContent: 'center',
  },
  promoBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: isDark ? 'rgba(192, 38, 211, 0.2)' : '#FCE7F3',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  promoBadgeText: {
    color: '#C026D3',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  promoTitle: { 
    fontSize: 15, 
    fontWeight: '800', 
    color: colors.text, 
    lineHeight: 21, 
    marginBottom: 4,
    marginTop: 4,
  },
  promoSubtitle: { 
    fontSize: 12, 
    color: colors.textSecondary, 
    lineHeight: 16, 
    marginBottom: 10,
  },
  bookNowButton: { 
    backgroundColor: '#FF1493', 
    paddingVertical: 8, 
    paddingHorizontal: 16, 
    borderRadius: 12, 
    alignSelf: 'flex-start',
    shadowColor: '#FF1493',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.28,
    shadowRadius: 4,
    elevation: 3,
  },
  bookNowText: { 
    color: '#FFFFFF', 
    fontWeight: '700', 
    fontSize: 12, 
    letterSpacing: 0.2,
  },
  promoImage: { 
    width: 90, 
    height: 110, 
    borderRadius: 12,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text, marginBottom: 12 },
  nearbyHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4, paddingHorizontal: 10 },
  nearbyTabsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  nearbyTab: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, backgroundColor: colors.surfaceSecondary },
  nearbyTabActiveOnline: { backgroundColor: '#C2410C' },
  nearbyTabActiveOffline: { backgroundColor: '#DDD6FE' },
  nearbyTabText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  nearbyTabTextActive: { color: '#FFFFFF' },
  nearbyTabTextActiveOffline: { color: '#4C1D95' },
  categoriesSection: { marginBottom: 24, marginTop: 8, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 },
  categoriesContainer: { paddingRight: 8, gap: 8 },
  categoryButton: { backgroundColor: colors.surface, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', minWidth: 80, borderWidth: 1, borderColor: colors.border },
  categoryButtonLabelContainer: { alignItems: 'center', marginTop: 6 },
  categoryButtonText: { fontSize: 11, fontWeight: '600', color: colors.primary, textAlign: 'center' },
  categoryCountText: { fontSize: 9, fontWeight: '500', color: colors.textSecondary, marginTop: 2 },
  categoriesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' },
  categoriesModalList: { flexGrow: 0, flexShrink: 1 },
  categoriesModalListContent: { paddingBottom: 24 },
  categoryItem: { width: (width - 64) / 3, alignItems: 'center', paddingVertical: 16 },
  categoryIconContainer: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.surfaceSecondary, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  categoryLabel: { fontSize: 13, fontWeight: '600', color: colors.text, textAlign: 'center' },
  categoryCount: { fontSize: 11, fontWeight: '500', color: colors.textSecondary, marginTop: 4, textAlign: 'center' },
  emptyContainer: { paddingVertical: 40, alignItems: 'center' },
  emptyText: { fontSize: 14, fontWeight: '700', color: colors.text, marginTop: 12 },
  emptySubtext: { fontSize: 12, color: colors.textSecondary, marginTop: 4, textAlign: 'center' },
  modalContent: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 90, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  bookingSheetText: { marginBottom: 8, color: colors.textSecondary },
  closeCircle: { backgroundColor: colors.surfaceSecondary, borderRadius: 20, width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  modalInput: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: colors.inputText, backgroundColor: colors.inputBackground, marginBottom: 14 },
  saveBtn: { backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  quickProfileOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.4)', justifyContent: 'center', alignItems: 'center' },
  quickProfileContainer: { backgroundColor: colors.surface, borderRadius: 24, padding: 20, width: width - 48 },
  quickProfileClose: { alignSelf: 'flex-end', padding: 4 },
  profileImageWrapper: { position: 'relative', width: 72, height: 72, alignSelf: 'center', marginBottom: 12 },
  quickProfileAvatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.surfaceSecondary },
  quickProfileNameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  quickProfileName: { fontSize: 18, fontWeight: '800', color: colors.text, textAlign: 'center' },
  quickProfileProfession: { fontSize: 13, fontWeight: '600', color: colors.primary, textAlign: 'center', marginTop: 2 },
  quickStats: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginVertical: 16, backgroundColor: colors.surfaceSecondary, borderRadius: 14, paddingVertical: 10 },
  statItem: { alignItems: 'center', width: 88 },
  divider: { width: 1, height: 20, backgroundColor: colors.border },
  statValue: { fontSize: 14, fontWeight: '700', color: colors.text },
  statLabel: { fontSize: 11, color: colors.textSecondary, marginTop: 1 },
  quickActionBtn: { backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  quickActionBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  quickActionBtnSecondary: { backgroundColor: colors.surface, borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 8, borderWidth: 1, borderColor: colors.border },
  quickActionBtnSecondaryText: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  showMoreBtn: { backgroundColor: colors.surface, borderRadius: 12, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: colors.border },
  showMoreText: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  useCurrentLocationBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.borderLight, backgroundColor: colors.primaryLight },
  useCurrentLocationText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  mandatoryProfileOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.6)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  mandatoryProfileCard: { backgroundColor: colors.surface, borderRadius: 20, padding: 24, width: '100%', alignItems: 'center' },
  mandatoryProfileTitle: { fontSize: 18, fontWeight: '800', color: colors.text, marginTop: 12, textAlign: 'center' },
  mandatoryProfileText: { fontSize: 13, color: colors.textSecondary, marginTop: 8, textAlign: 'center', lineHeight: 18 },
  mandatoryProfileBtn: { backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14, alignSelf: 'stretch', alignItems: 'center', marginTop: 20 },
  mandatoryProfileBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  mandatoryProfileSecondaryBtn: { paddingVertical: 12, alignSelf: 'stretch', alignItems: 'center', marginTop: 8 },
  mandatoryProfileSecondaryBtnText: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  locationSheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  locationSheetContainer: { width: '100%', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 16, paddingHorizontal: 24, paddingBottom: 36, alignItems: 'center' },
  locationSheetCloseBtn: { alignSelf: 'flex-end', width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  locationIllustrationCircle: { width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  locationSheetTitle: { fontSize: 20, fontWeight: '800', textAlign: 'center', marginBottom: 8 },
  locationSheetSubtitle: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 28, paddingHorizontal: 8 },
  allowLocationBtn: { alignSelf: 'stretch', paddingVertical: 15, borderRadius: 28, alignItems: 'center', marginBottom: 12 },
  allowLocationBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  maybeLaterBtn: { alignSelf: 'stretch', paddingVertical: 15, borderRadius: 28, alignItems: 'center' },
  maybeLaterBtnText: { fontWeight: '700', fontSize: 15 },
  uploadBanner: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, marginHorizontal: 10, marginTop: 8, borderRadius: 12 },
  uploadText: { fontSize: 13, fontWeight: '600' },
  progressBarBackground: { height: 4, backgroundColor: '#E2E8F0', borderRadius: 2, marginTop: 6, overflow: 'hidden', width: '100%' },
  progressBarFill: { height: '100%', borderRadius: 2 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
    justifyContent: 'flex-end',
  },
  hireSheetContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: Platform.OS === 'ios' ? 40 : 24,
  },
  hireSheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  hireSheetTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  closeBtnIcon: {
    padding: 4,
  },
  requestingLabel: {
    fontSize: 14,
    marginBottom: 12,
  },
  describeContainer: {
    marginBottom: 16,
  },
  aiBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  aiLabelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FDF2F8',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  aiLabelText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#C026D3',
  },
  aiActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  aiActionText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#C026D3',
  },
  hireSheetInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 14,
    minHeight: 85,
    textAlignVertical: 'top',
  },
  btnHireSingle: {
    backgroundColor: '#C026D3',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  btnHireSingleText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  btnBroadcastSearch: {
    backgroundColor: '#FDF2F8',
    borderWidth: 1,
    borderColor: '#F472B6',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  btnBroadcastSearchText: {
    color: '#C026D3',
    fontWeight: '700',
    fontSize: 15,
  },
  btnCancelHire: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnCancelHireText: {
    fontWeight: '700',
    fontSize: 15,
  },
});