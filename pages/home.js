import React, { useState, useEffect, useCallback } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  TextInput,
  FlatList,
  Modal,
  ActivityIndicator,
  Alert,
  Dimensions,
  StatusBar,
  RefreshControl,
  Linking,
} from 'react-native';
import { SafeAreaView as SafeAreaViewContext } from 'react-native-safe-area-context';

import Icon from 'react-native-vector-icons/MaterialIcons';
import { supabase } from '../confi/supabase';

// Import Zustand Stores
import { useAuthStore } from '../store/useAuthStore';
import { useLocationStore } from '../store/useLocationStore';
import { useProviderStore } from '../store/useProviderStore';

const { width } = Dimensions.get('window');

export default function UserDashboard({ navigation }) {
  // Zustand Stores
  const { currentUser, authLoading, initializeAuth } = useAuthStore();

  const {
    userLocation,
    locationAddress,
    locationScope,
    userLga,
    loadingLocation,
    loadUserLocation,
    updateLocationAddress,
  } = useLocationStore();

  const {
    providers,
    activeBooking,
    loading,
    refreshing,
    searchQuery,
    searchResults,
    searching,
    showLocationModal,
    showSearchModal,
    showQuickProfile,
    selectedProfile,
    unreadCount,
    requestBadge,
    showActionsMenu,
    loadProviders,
    loadActiveBooking,
    searchProviders,
    sendBookingRequest,
    cancelBookingRequest,
    updateBadges,
    subscribeToBookings,
    subscribeToMessages,
    unsubscribeAll,
    setShowLocationModal,
    setShowSearchModal,
    setShowQuickProfile,
    setSelectedProfile,
    setUnreadCount,
    setRequestBadge,
    setShowActionsMenu,
    setSearchQuery,
    setRefreshing,
  } = useProviderStore();

  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    initializeApp();

    // Cleanup on unmount
    return () => {
      unsubscribeAll?.();
    };
  }, []);

  async function initializeApp() {
  try {
    const user = await initializeAuth();
    
    if (!user) {
      console.warn('No authenticated user found');
      navigation?.navigate('AuthStack', { screen: 'Login' });
      return;
    }

    const location = await loadUserLocation(user.id);
    console.log('Location loaded:', location);

    // Read scope/lga from the store after loadUserLocation resolves
    const { locationScope: scope, userLga: lga } = useLocationStore.getState();
    await loadProviders(user.id, location, scope, lga);

    await loadActiveBooking(user.id);
    updateBadges(user.id);

    // Check if subscription functions exist before calling
    if (typeof subscribeToBookings === 'function') {
      subscribeToBookings(user.id);
    }
    if (typeof subscribeToMessages === 'function') {
      subscribeToMessages(user.id);
    }

    setInitialized(true);
  } catch (error) {
    console.error('App initialization error:', error);
    Alert.alert('Error', 'Failed to initialize app');
  }
}

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (!currentUser?.id) {
        console.warn('No current user for refresh');
        setRefreshing(false);
        return;
      }

      const location = await loadUserLocation(currentUser.id);
      const { locationScope: scope, userLga: lga } = useLocationStore.getState();
      await loadProviders(currentUser.id, location, scope, lga);
      await loadActiveBooking(currentUser.id);
      updateBadges(currentUser.id);
    } catch (error) {
      console.error('onRefresh error:', error);
      Alert.alert('Error', 'Failed to refresh');
    } finally {
      setRefreshing(false);
    }
  }, [currentUser, loadUserLocation, loadProviders, loadActiveBooking, updateBadges, setRefreshing]);

  const calculateDistance = (lat1, lng1, lat2, lng2) => {
    if (!lat1 || !lng1 || !lat2 || !lng2) return null;
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) *
        Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const sortedProviders = [...providers].sort((a, b) => (a.distance || Infinity) - (b.distance || Infinity));

  async function handleRequest(providerId) {
    if (!currentUser?.id) {
      Alert.alert('Not Logged In', 'Please log in first');
      return;
    }

    Alert.alert('Connect with Expert', 'Send a prompt connection request to this professional?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Connect',
        onPress: async () => {
          try {
            await sendBookingRequest(currentUser.id, providerId, userLocation, locationAddress);
            await loadProviders(currentUser.id, userLocation, locationScope, userLga);
            updateBadges(currentUser.id);
            Alert.alert('Success', 'Your request has been sent! 🎉');
          } catch (error) {
            console.error('handleRequest error:', error);
            Alert.alert('Error', 'Failed to send request');
          }
        },
      },
    ]);
  }

  async function handleCancel(bookingId, providerId) {
    Alert.alert('Revoke Request?', 'Are you sure you want to cancel this request?', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Withdraw Request',
        style: 'destructive',
        onPress: async () => {
          try {
            if (!currentUser?.id) {
              Alert.alert('Error', 'User not authenticated');
              return;
            }
            await cancelBookingRequest(currentUser.id, providerId);
            await loadProviders(currentUser.id, userLocation, locationScope, userLga);
            updateBadges(currentUser.id);
            Alert.alert('Success', 'Request cancelled');
          } catch (error) {
            console.error('handleCancel error:', error);
            Alert.alert('Error', 'Failed to cancel request');
          }
        },
      },
    ]);
  }

  async function handleLoadProfilePreview(userId) {
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url, cover_url, bio, address, latitude, longitude, age, rating, profession')
        .eq('id', userId)
        .maybeSingle();

      if (profile) {
        const distance =
          userLocation.lat && userLocation.lng
            ? calculateDistance(userLocation.lat, userLocation.lng, profile.latitude, profile.longitude)
            : null;

        setSelectedProfile({
          ...profile,
          distance: distance?.toFixed(1),
          area: profile.address?.split(',')[0] || 'Nearby',
        });
        setShowQuickProfile(true);
      }
    } catch (error) {
      console.error('handleLoadProfilePreview error:', error);
      Alert.alert('Error', 'Failed to load profile');
    }
  }

  // Show loading while initializing
  if (!initialized || authLoading) {
    return (
      <SafeAreaViewContext style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.logo}>Fastme</Text>
        </View>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#4F46E5" />
          <Text style={styles.loadingText}>Sourcing nearby experts...</Text>
        </View>
      </SafeAreaViewContext>
    );
  }

  return (
    <SafeAreaViewContext style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.logo}>Fastme</Text>
          <TouchableOpacity style={styles.locationSelector} onPress={() => setShowLocationModal(true)}>
            <Icon name="location-on" size={14} color="#4F46E5" />
            <Text style={styles.locationSelectorText} numberOfLines={1}>
              {locationAddress}
            </Text>
            <Icon name="arrow-drop-down" size={16} color="#4B5563" />
          </TouchableOpacity>
        </View>
        <View style={styles.headerIcons}>
          <TouchableOpacity style={styles.headerBtn} onPress={() => navigation?.navigate('History')}>
            <Icon name="history" size={22} color="#1F2937" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerBtn} onPress={() => setShowSearchModal(true)}>
            <Icon name="search" size={22} color="#1F2937" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerBtn}>
            <Icon name="notifications-none" size={22} color="#1F2937" />
            {requestBadge > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{requestBadge > 99 ? '99+' : requestBadge}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#4F46E5" />}
      >
        {/* Active Booking */}
        {activeBooking && (
          <View style={styles.activeBookingCard}>
            <View style={styles.activeBookingHeader}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <View style={styles.liveStatusRow}>
                  <View style={styles.liveIndicator} />
                  <Text style={styles.activeBookingLabel}>Active Connection</Text>
                </View>
                <Text style={styles.activeBookingProvider}>{activeBooking.profiles?.full_name}</Text>
                <Text style={styles.professionTextTag}>{activeBooking.profiles?.profession || 'Artisan'}</Text>
              </View>
              <View style={styles.statusBadge}>
                <Text style={styles.statusBadgeText}>{activeBooking.status}</Text>
              </View>
            </View>

            {activeBooking.profiles?.phone && (
              <TouchableOpacity
                style={styles.contactSection}
                onPress={() => Linking.openURL(`tel:${activeBooking.profiles.phone}`)}
              >
                <Icon name="phone" size={16} color="#4F46E5" />
                <Text style={styles.phoneNumber}>{activeBooking.profiles.phone}</Text>
              </TouchableOpacity>
            )}

            <View style={styles.activeBookingActions}>
              <TouchableOpacity
                style={styles.actionButton}
                onPress={() =>
                  navigation?.navigate('Chat', {
                    with: activeBooking.provider_id,
                    name: activeBooking.profiles?.full_name,
                  })
                }
              >
                <Icon name="chat-bubble-outline" size={16} color="#fff" />
                <Text style={styles.actionButtonText}>Chat</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionButton, styles.mapButton]}
                onPress={() => setShowActionsMenu(!showActionsMenu)}
              >
                <Icon name="map" size={16} color="#4F46E5" />
                <Text style={[styles.actionButtonText, { color: '#4F46E5' }]}>Track Map</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Nearby Carousel */}
        {sortedProviders.length > 0 && (
          <View style={styles.nearestSection}>
            <Text style={styles.sectionTitle}>Nearest Professionals</Text>
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={sortedProviders.slice(0, 10)}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.nearestCard}
                  onPress={() => handleLoadProfilePreview(item.id)}
                  activeOpacity={0.9}
                >
                  <Image
                    source={{
                      uri:
                        item.avatar_url ||
                        `https://ui-avatars.com/api/?name=${encodeURIComponent(item.full_name)}`,
                    }}
                    style={styles.nearestAvatar}
                  />
                  <View style={styles.nearestInfo}>
                    <Text style={styles.nearestName} numberOfLines={1}>
                      {item.full_name}
                    </Text>
                    <Text style={styles.nearestProfessionText} numberOfLines={1}>
                      {item.profession || 'Specialist'}
                    </Text>
                    <View style={styles.metaRow}>
                      <Icon
                        name="navigation"
                        size={12}
                        color="#4F46E5"
                        style={{ transform: [{ rotate: '45deg' }] }}
                      />
                      <Text style={styles.nearestDistance}>
                        {item.distance ? `${item.distance.toFixed(1)} km` : '—'}
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              )}
              contentContainerStyle={styles.carouselContainer}
            />
          </View>
        )}

        {/* Grid */}
        {sortedProviders.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Icon name="explore" size={48} color="#9CA3AF" />
            <Text style={styles.emptyText}>No professionals found near you</Text>
            <Text style={styles.emptySubtext}>Try refining your current location or check back soon.</Text>
          </View>
        ) : (
          <>
            <Text style={styles.sectionTitle}>All Available Experts</Text>
            <View style={styles.providersGrid}>
              {sortedProviders.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.providerCard}
                  onPress={() => handleLoadProfilePreview(item.id)}
                  activeOpacity={0.9}
                >
                  <View style={styles.imageContainer}>
                    <Image
                      source={{
                        uri:
                          item.avatar_url ||
                          `https://ui-avatars.com/api/?name=${encodeURIComponent(item.full_name)}`,
                      }}
                      style={styles.providerImage}
                    />
                    <View style={styles.distanceBadge}>
                      <Text style={styles.distanceBadgeText}>
                        {item.distance ? `${item.distance.toFixed(1)}km` : '—'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.cardContent}>
                    <Text style={styles.providerName} numberOfLines={1}>
                      {item.full_name}
                    </Text>
                    <Text style={styles.professionText} numberOfLines={1}>
                      {item.profession || 'Specialist'}
                    </Text>

                    <View style={styles.metaInlineRow}>
                      <View style={styles.iconTextWrapper}>
                        <Icon name="star" size={14} color="#FBBF24" />
                        <Text style={styles.ratingText}>4.8</Text>
                      </View>
                      <View style={[styles.iconTextWrapper, { flex: 1 }]}>
                        <Icon name="place" size={13} color="#6B7280" />
                        <Text style={styles.locationText} numberOfLines={1}>
                          {item.area}
                        </Text>
                      </View>
                    </View>

                    {item.bookingStatus === 'pending' ? (
                      <TouchableOpacity
                        style={[styles.connectButton, styles.cancelButton]}
                        onPress={() => handleCancel(item.id, item.id)}
                      >
                        <Icon name="hourglass-empty" size={14} color="#4F46E5" />
                        <Text style={[styles.connectButtonText, { color: '#4F46E5' }]}>Pending</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={styles.connectButton}
                        onPress={() => handleRequest(item.id)}
                      >
                        <Text style={styles.connectButtonText}>Connect</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      {/* Location Modal */}
      <Modal visible={showLocationModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Set Delivery Location</Text>
              <TouchableOpacity onPress={() => setShowLocationModal(false)} style={styles.closeCircle}>
                <Icon name="close" size={20} color="#1F2937" />
              </TouchableOpacity>
            </View>
            <View style={styles.locationDisplayBox}>
              <Icon name="my-location" size={16} color="#4F46E5" />
              <Text style={styles.locationDisplay}>{locationAddress}</Text>
            </View>
            <TextInput
              style={styles.modalInput}
              placeholder="Search or enter home address..."
              placeholderTextColor="#9CA3AF"
              value={locationAddress}
              onChangeText={updateLocationAddress}
            />
            <TouchableOpacity style={styles.saveBtn} onPress={() => setShowLocationModal(false)}>
              <Text style={styles.saveBtnText}>Confirm Location</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Search Modal */}
      <Modal visible={showSearchModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Search Marketplace</Text>
              <TouchableOpacity onPress={() => setShowSearchModal(false)} style={styles.closeCircle}>
                <Icon name="close" size={20} color="#1F2937" />
              </TouchableOpacity>
            </View>

            <View style={styles.searchInputWrapper}>
              <Icon name="search" size={18} color="#6B7280" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search trades, artisans, profiles..."
                placeholderTextColor="#9CA3AF"
                value={searchQuery}
                onChangeText={searchProviders}
              />
            </View>

            {searching ? (
              <ActivityIndicator size="small" color="#4F46E5" style={{ marginVertical: 20 }} />
            ) : searchResults.length > 0 ? (
              <FlatList
                data={searchResults}
                keyExtractor={(item) => item.id}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.searchResultItem}
                    onPress={() => {
                      handleLoadProfilePreview(item.id);
                      setShowSearchModal(false);
                    }}
                  >
                    <Image
                      source={{
                        uri:
                          item.avatar_url ||
                          `https://ui-avatars.com/api/?name=${encodeURIComponent(item.full_name)}`,
                      }}
                      style={styles.searchResultAvatar}
                    />
                    <View style={styles.searchResultInfo}>
                      <Text style={styles.searchResultName}>{item.full_name}</Text>
                      <Text style={styles.searchProfessionText}>{item.profession || 'Expert'}</Text>
                    </View>
                    <Icon name="chevron-right" size={18} color="#9CA3AF" />
                  </TouchableOpacity>
                )}
              />
            ) : searchQuery.length > 1 ? (
              <View style={styles.noResultsContainer}>
                <Text style={styles.noResultsText}>No specialists found matches</Text>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Quick Profile Modal */}
      <Modal visible={showQuickProfile} transparent animationType="fade">
        <View style={styles.quickProfileOverlay}>
          <View style={styles.quickProfileContainer}>
            <TouchableOpacity style={styles.quickProfileClose} onPress={() => setShowQuickProfile(false)}>
              <Icon name="close" size={20} color="#1F2937" />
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
                  <View style={styles.onlineDot} />
                </View>

                <Text style={styles.quickProfileName}>{selectedProfile.full_name}</Text>
                <Text style={styles.quickProfileProfession}>
                  {selectedProfile.profession || 'Verified Expert'}
                </Text>

                <View style={styles.quickStats}>
                  <View style={styles.statItem}>
                    <Text style={styles.statValue}>★ {selectedProfile.rating?.toFixed(1) || '4.8'}</Text>
                    <Text style={styles.statLabel}>Rating</Text>
                  </View>
                  <View style={styles.divider} />
                  <View style={styles.statItem}>
                    <Text style={styles.statValue}>{selectedProfile.distance || '—'}km</Text>
                    <Text style={styles.statLabel}>Distance</Text>
                  </View>
                </View>

                <Text style={styles.quickBio}>
                  {selectedProfile.bio || 'Premium verified artisan operating with specialized structural systems.'}
                </Text>

            <TouchableOpacity
              style={styles.quickActionBtn}
              onPress={() => {
                navigation.navigate("Chat", {
                  screen: "ChatScreen",
                  params: {
                    receiverId: selectedProfile.id,
                    receiverName: selectedProfile.full_name,
                  },
                });

                setShowQuickProfile(false);
              }}
            >
              <Text style={styles.quickActionBtnText}>
                Start Conversation
              </Text>
            </TouchableOpacity>

                <TouchableOpacity
                  style={styles.quickActionBtnSecondary}
                  onPress={() => {
                    navigation?.navigate('Profile', { userId: selectedProfile.id });
                    setShowQuickProfile(false);
                  }}
                >
                  <Text style={styles.quickActionBtnSecondaryText}>View Portfolio</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaViewContext>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  logo: { fontSize: 22, fontWeight: '800', color: '#1E293B', letterSpacing: -0.5 },
  locationSelector: { flexDirection: 'row', alignItems: 'center', marginTop: 3, maxWidth: width * 0.5 },
  locationSelectorText: { fontSize: 12, color: '#4B5563', fontWeight: '500', marginLeft: 4, marginRight: 2 },
  headerIcons: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerBtn: { padding: 6, position: 'relative' },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: '#EF4444',
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  badgeText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  content: { flex: 1, paddingHorizontal: 16, marginTop: 8 },
  activeBookingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#e546b3',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
  },
  liveStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  liveIndicator: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#10B981' },
  activeBookingLabel: { fontSize: 11, fontWeight: '700', color: '#10B981', textTransform: 'uppercase', letterSpacing: 0.5 },
  activeBookingProvider: { fontSize: 18, fontWeight: '800', color: '#1E293B' },
  professionTextTag: { fontSize: 13, fontWeight: '600', color: '#e546b3', marginTop: 1 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, backgroundColor: '#EEF2FF', alignSelf: 'flex-start' },
  statusBadgeText: { fontSize: 11, fontWeight: '700', color: '#e546b3', textTransform: 'uppercase' },
  contactSection: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 12, padding: 10, backgroundColor: '#F8FAFC', borderRadius: 12, alignSelf: 'baseline' },
  phoneNumber: { fontSize: 14, fontWeight: '700', color: '#1E293B' },
  activeBookingActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  actionButton: {
    flex: 1,
    backgroundColor: '#e546b3',
    borderRadius: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  mapButton: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0' },
  actionButtonText: { color: '#FFFFFF', fontWeight: '600', fontSize: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#1E293B', marginBottom: 12, letterSpacing: -0.2 },
  nearestSection: { marginBottom: 24 },
  carouselContainer: { paddingRight: 16, gap: 12 },
  nearestCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    width: width * 0.65,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  nearestAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#F1F5F9' },
  nearestInfo: { flex: 1 },
  nearestName: { fontSize: 14, fontWeight: '700', color: '#1E293B' },
  nearestProfessionText: { fontSize: 12, color: '#64748B', fontWeight: '500', marginVertical: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  nearestDistance: { fontSize: 11, color: '#e546b3', fontWeight: '600' },
  loadingContainer: { paddingVertical: 40, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 8, color: '#64748B', fontSize: 13 },
  emptyContainer: { paddingVertical: 40, alignItems: 'center' },
  emptyText: { fontSize: 14, fontWeight: '700', color: '#334155', marginTop: 12 },
  emptySubtext: { fontSize: 12, color: '#64748B', marginTop: 4, textAlign: 'center' },
  providersGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 24 },
  providerCard: { width: (width - 44) / 2, backgroundColor: '#FFFFFF', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#F1F5F9' },
  imageContainer: { width: '100%', height: 110, backgroundColor: '#F1F5F9', position: 'relative' },
  providerImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  distanceBadge: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  distanceBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  cardContent: { padding: 12 },
  providerName: { fontSize: 14, fontWeight: '700', color: '#1E293B' },
  professionText: { fontSize: 12, fontWeight: '600', color: '#64748B', marginTop: 1 },
  metaInlineRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, marginBottom: 10 },
  iconTextWrapper: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  ratingText: { fontSize: 11, fontWeight: '700', color: '#1E293B' },
  locationText: { fontSize: 11, color: '#64748B', fontWeight: '500' },
  connectButton: {
    backgroundColor: '#e546b3',
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  cancelButton: { backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  connectButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.3)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 36 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#1E293B' },
  closeCircle: { backgroundColor: '#F1F5F9', borderRadius: 20, width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  locationDisplayBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, backgroundColor: '#EEF2FF', borderRadius: 12, marginBottom: 12 },
  locationDisplay: { fontSize: 13, color: '#e546b3', fontWeight: '600', flex: 1 },
  modalInput: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1E293B',
    backgroundColor: '#F8FAFC',
    marginBottom: 14,
  },
  searchInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
    marginBottom: 16,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#1E293B', padding: 0 },
  saveBtn: { backgroundColor: '#e546b3', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  searchResultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  searchResultAvatar: { width: 36, height: 36, borderRadius: 18, marginRight: 12, backgroundColor: '#F1F5F9' },
  searchResultInfo: { flex: 1 },
  searchResultName: { fontSize: 14, fontWeight: '700', color: '#1E293B' },
  searchProfessionText: { fontSize: 12, color: '#64748B', marginTop: 1 },
  noResultsContainer: { paddingVertical: 24, alignItems: 'center' },
  noResultsText: { color: '#64748B', fontSize: 13 },
  quickProfileOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.4)', justifyContent: 'center', alignItems: 'center' },
  quickProfileContainer: { backgroundColor: '#FFFFFF', borderRadius: 24, padding: 20, width: width - 48 },
  quickProfileClose: { alignSelf: 'flex-end', padding: 4 },
  profileImageWrapper: { position: 'relative', width: 72, height: 72, alignSelf: 'center', marginBottom: 12 },
  quickProfileAvatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#F1F5F9' },
  onlineDot: { position: 'absolute', bottom: 2, right: 2, width: 14, height: 14, borderRadius: 7, backgroundColor: '#10B981', borderWidth: 2, borderColor: '#fff' },
  quickProfileName: { fontSize: 18, fontWeight: '800', color: '#1E293B', textAlign: 'center' },
  quickProfileProfession: { fontSize: 13, fontWeight: '600', color: '#e546b3', textAlign: 'center', marginTop: 2 },
  quickStats: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginVertical: 16,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    paddingVertical: 10,
  },
  statItem: { alignItems: 'center', width: 100 },
  divider: { width: 1, height: 20, backgroundColor: '#E2E8F0' },
  statValue: { fontSize: 14, fontWeight: '700', color: '#1E293B' },
  statLabel: { fontSize: 11, color: '#64748B', marginTop: 1 },
  quickBio: { fontSize: 13, color: '#4B5563', textAlign: 'center', lineHeight: 18, paddingHorizontal: 10, marginBottom: 20 },
  quickActionBtn: {
    backgroundColor: '#e546b3',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  quickActionBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  quickActionBtnSecondary: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  quickActionBtnSecondaryText: { color: '#e546b3', fontWeight: '700', fontSize: 14 },
});