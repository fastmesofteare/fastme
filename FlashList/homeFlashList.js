// FlashList/homeFlashList.js
import React, {
  useCallback,
  forwardRef,
  useImperativeHandle,
  useState,
} from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  Pressable,
  StyleSheet,
  RefreshControl,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { FlashList } from '@shopify/flash-list';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
  Easing,
} from 'react-native-reanimated';
import Icon from 'react-native-vector-icons/MaterialIcons';
import VerifiedBadge from '../components/VerifiedBadge';

import {
  useCardPressScale,
  useOnlinePulse,
} from '../Reanimated/homeReanimated';

// ============================================================
// 1. 3D FLIP PROMO BANNER (FRONT & BACK FLIP)
// ============================================================

export const PromoCarousel = forwardRef(function PromoCarousel(
  {
    slides = [],
    itemWidth,
    styles,
    onPromoAction,
    heroImageSource,
  },
  ref
) {
  const [isFlipped, setIsFlipped] = useState(false);
  const flipAnim = useSharedValue(0);

  const frontSlide = slides[0] || {};
  const backSlide = slides[1] || slides[0] || {};

  const toggleFlip = useCallback(() => {
    const nextFlipped = !isFlipped;
    flipAnim.value = withTiming(nextFlipped ? 180 : 0, {
      duration: 320,
      easing: Easing.bezier(0.25, 0.1, 0.25, 1),
    });
    setIsFlipped(nextFlipped);
  }, [isFlipped, flipAnim]);

  useImperativeHandle(ref, () => ({
    flip: toggleFlip,
    scrollToOffset: () => toggleFlip(),
    scrollToIndex: () => toggleFlip(),
  }));

  const frontAnimatedStyle = useAnimatedStyle(() => {
    const rotateValue = interpolate(flipAnim.value, [0, 180], [0, 180]);
    const scale = interpolate(flipAnim.value, [0, 90, 180], [1, 0.96, 1]);

    return {
      transform: [
        { perspective: 1400 },
        { scale },
        { rotateY: `${rotateValue}deg` },
      ],
      opacity: flipAnim.value >= 90 ? 0 : 1,
      zIndex: flipAnim.value < 90 ? 10 : 0,
    };
  });

  const backAnimatedStyle = useAnimatedStyle(() => {
    const rotateValue = interpolate(flipAnim.value, [0, 180], [180, 360]);
    const scale = interpolate(flipAnim.value, [0, 90, 180], [1, 0.96, 1]);

    return {
      transform: [
        { perspective: 1400 },
        { scale },
        { rotateY: `${rotateValue}deg` },
      ],
      opacity: flipAnim.value < 90 ? 0 : 1,
      zIndex: flipAnim.value >= 90 ? 10 : 0,
    };
  });

  return (
    <View style={[styles.promoCarouselWrapper, { width: itemWidth }]}>
      <View style={flipStyles.container}>
        <Animated.View
          pointerEvents={isFlipped ? 'none' : 'auto'}
          style={[
            styles.promoBanner,
            flipStyles.bannerAbsolute,
            frontAnimatedStyle,
          ]}
        >
          <View style={styles.promoContent}>
            <View style={flipStyles.topMetaRow}>
              {Boolean(frontSlide.badge) && (
                <View style={styles.promoBadgePill}>
                  <Icon
                    name={frontSlide.icon === 'sparkles' ? 'auto-awesome' : 'verified'}
                    size={13}
                    color="#C026D3"
                  />
                  <Text style={styles.promoBadgeText}>{frontSlide.badge}</Text>
                </View>
              )}

              <TouchableOpacity
                onPress={toggleFlip}
                style={flipStyles.flipBadgeBtn}
                activeOpacity={0.7}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Icon name="cached" size={18} color="#C026D3" />
                <Text style={flipStyles.flipBadgeText}>Flip</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.promoTitle}>{frontSlide.title}</Text>
            <Text style={styles.promoSubtitle} numberOfLines={2}>
              {frontSlide.subtitle}
            </Text>

            <TouchableOpacity
              style={styles.bookNowButton}
              activeOpacity={0.85}
              onPress={() => onPromoAction(frontSlide.action)}
            >
              <Text style={styles.bookNowText}>{frontSlide.buttonLabel}</Text>
            </TouchableOpacity>
          </View>

          <Image
            source={heroImageSource}
            style={styles.promoImage}
            resizeMode="contain"
          />
        </Animated.View>

        <Animated.View
          pointerEvents={!isFlipped ? 'none' : 'auto'}
          style={[
            styles.promoBanner,
            flipStyles.bannerAbsolute,
            flipStyles.backBanner,
            backAnimatedStyle,
          ]}
        >
          <View style={styles.promoContent}>
            <View style={flipStyles.topMetaRow}>
              {Boolean(backSlide.badge) && (
                <View style={styles.promoBadgePill}>
                  <Icon
                    name="verified"
                    size={13}
                    color="#C026D3"
                  />
                  <Text style={styles.promoBadgeText}>
                    {backSlide.badge}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                onPress={toggleFlip}
                style={flipStyles.flipBadgeBtn}
                activeOpacity={0.7}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Icon name="cached" size={18} color="#C026D3" />
                <Text style={flipStyles.flipBadgeText}>Flip</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.promoTitle}>{backSlide.title}</Text>
            <Text style={styles.promoSubtitle} numberOfLines={2}>
              {backSlide.subtitle}
            </Text>

            <TouchableOpacity
              style={styles.bookNowButton}
              activeOpacity={0.85}
              onPress={() => onPromoAction(backSlide.action)}
            >
              <Text style={styles.bookNowText}>{backSlide.buttonLabel}</Text>
            </TouchableOpacity>
          </View>

          <Image
            source={heroImageSource}
            style={styles.promoImage}
            resizeMode="contain"
          />
        </Animated.View>
      </View>
    </View>
  );
});

const flipStyles = StyleSheet.create({
  container: {
    width: '100%',
    height: 184,
    position: 'relative',
  },
  bannerAbsolute: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    marginHorizontal: 0,
    borderRadius: 0,
    backfaceVisibility: 'hidden',
  },
  backBanner: {
    borderTopColor: '#FCE7F3',
    borderBottomColor: '#FCE7F3',
  },
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginBottom: 6,
  },
  flipBadgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.2,
    borderColor: '#FCE7F3',
    shadowColor: '#C026D3',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
    elevation: 3,
  },
  flipBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#C026D3',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
});

// ============================================================
// 2. CATEGORY STRIP
// ============================================================

export function CategoryStrip({
  categories,
  selectedCategoryFilter,
  categoryCounts,
  styles,
  colors,
  onToggleCategory,
  onPressMore,
  showMore,
}) {
  const renderItem = useCallback(
    ({ item }) => {
      const isSelected = selectedCategoryFilter?.id === item.id;
      return (
        <TouchableOpacity
          style={[
            styles.categoryButton,
            isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
          ]}
          onPress={() => onToggleCategory(item)}
        >
          <Icon
            name={item.icon}
            size={24}
            color={isSelected ? colors.textInverse : colors.primary}
          />
          <View style={styles.categoryButtonLabelContainer}>
            <Text style={[styles.categoryButtonText, isSelected && { color: '#FFFFFF' }]}>
              {item.label}
            </Text>
            <Text style={[styles.categoryCountText, isSelected && { color: '#FFFFFF' }]}>
              ({categoryCounts[item.profession] || 0})
            </Text>
          </View>
        </TouchableOpacity>
      );
    },
    [selectedCategoryFilter, categoryCounts, styles, colors, onToggleCategory]
  );

  return (
    <View style={styles.categoriesSection}>
      <View style={{ flex: 1 }}>
        <FlashList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={categories}
          keyExtractor={(item) => item.id}
          estimatedItemSize={110}
          renderItem={renderItem}
          contentContainerStyle={styles.categoriesContainer}
        />
      </View>

      {showMore && (
        <TouchableOpacity style={[styles.categoryButton, { marginLeft: 8 }]} onPress={onPressMore}>
          <Icon name="add" size={24} color={colors.primary} />
          <Text style={styles.categoryButtonText}>More</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ============================================================
// 3. PROVIDER GRID LIST & CARD
// ============================================================

function ProviderCard({
  provider,
  colors,
  formatDistance,
  isProviderOnline,
  onPressCard,
  onPressConnect,
}) {
  const isPending = provider.bookingStatus === 'pending';
  const isAccepted = provider.bookingStatus === 'accepted';
  const online = isProviderOnline(provider);

  const { style: pressStyle, onPressIn, onPressOut } = useCardPressScale();
  const pulseStyle = useOnlinePulse(online);

  return (
    <Animated.View style={[pressStyle, { flex: 1, width: '100%' }]}>
      <Pressable
        style={[cardStyles.card, { backgroundColor: colors.surface, borderColor: colors.borderLight }]}
        onPress={() => onPressCard(provider)}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
      >
        <View style={cardStyles.topBadgesRow}>
          <View style={[cardStyles.distanceBadge, { backgroundColor: '#334155' }]}>
            <Text style={cardStyles.badgeText}>
              {typeof provider.distanceMeters === 'number'
                ? formatDistance(provider.distanceMeters)
                : 'Near'}
            </Text>
          </View>

          <View style={[cardStyles.statusBadge, { backgroundColor: online ? '#10B981' : '#64748B' }]}>
            <Text style={cardStyles.badgeText}>{online ? 'Online' : 'Offline'}</Text>
          </View>
        </View>

        <View style={cardStyles.avatarWrapper}>
          <ExpoImage
            source={{
              uri:
                provider.avatar_url ||
                `https://ui-avatars.com/api/?name=${encodeURIComponent(
                  provider.full_name || 'User'
                )}`,
            }}
            style={cardStyles.circleAvatar}
            cachePolicy="memory-disk"
            recyclingKey={String(provider.id)}
            transition={150}
          />
          {online && (
            <Animated.View
              style={[
                cardStyles.activeDot,
                { backgroundColor: '#10B981' },
                pulseStyle,
              ]}
            />
          )}
        </View>

        <View style={cardStyles.cardInfo}>
          <View style={cardStyles.nameRow}>
            <Text style={[cardStyles.providerName, { color: colors.text }]} numberOfLines={1}>
              {provider.full_name}
            </Text>
            {provider.is_verified === true && (
              <VerifiedBadge isVerified badgeSize={14} style={{ marginLeft: 4 }} />
            )}
          </View>

          <Text style={[cardStyles.professionText, { color: colors.textSecondary }]} numberOfLines={1}>
            {provider.profession || 'Expert'} • {provider.jobs_completed || 0} jobs
          </Text>

          <View style={cardStyles.ratingRow}>
            <Icon name="star" size={14} color="#F59E0B" />
            <Text style={[cardStyles.ratingValue, { color: colors.text }]}>
              {(provider.rating_avg || provider.rating || 0).toFixed(1)}
            </Text>
            <Text style={cardStyles.bulletDot}>•</Text>
            <Text style={[cardStyles.reviewCount, { color: colors.textSecondary }]}>
              {provider.rating_count || 0} reviews
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.8}
            style={[
              cardStyles.actionButton,
              {
                backgroundColor:
                  isPending || isAccepted
                    ? colors.surfaceSecondary || '#F1F5F9'
                    : colors.primary || '#FF1493',
              },
            ]}
            onPress={() => onPressConnect(provider, { isPending, isAccepted })}
          >
            <Text
              style={[
                cardStyles.actionButtonText,
                { color: isPending || isAccepted ? colors.text : '#FFFFFF' },
              ]}
            >
              {isPending ? 'Cancel Request' : isAccepted ? 'Accepted' : 'Hire Now'}
            </Text>
          </TouchableOpacity>
        </View>
      </Pressable>
    </Animated.View>
  );
}

function ProviderGridItem(props) {
  return (
    <View style={gridItemLayout.cell}>
      <ProviderCard {...props} />
    </View>
  );
}

const gridItemLayout = StyleSheet.create({
  cell: {
    flex: 1,
    padding: 6,
  },
});

export function ProviderGridList({
  providers,
  numColumns = 2,
  estimatedItemSize = 310,
  styles,
  colors,
  formatDistance,
  isProviderOnline,
  onPressCard,
  onPressConnect,
  ListHeaderComponent,
  ListFooterComponent,
  ListEmptyComponent,
  onScroll,
  scrollEventThrottle,
  refreshing,
  onRefresh,
}) {
  const renderItem = useCallback(
    ({ item }) => (
      <ProviderGridItem
        provider={item}
        colors={colors}
        styles={styles}
        formatDistance={formatDistance}
        isProviderOnline={isProviderOnline}
        onPressCard={onPressCard}
        onPressConnect={onPressConnect}
      />
    ),
    [colors, styles, formatDistance, isProviderOnline, onPressCard, onPressConnect]
  );

  return (
    <FlashList
      data={providers}
      numColumns={numColumns}
      keyExtractor={(item) => String(item.id)}
      estimatedItemSize={estimatedItemSize}
      renderItem={renderItem}
      contentContainerStyle={styles?.providersGrid || cardStyles.listContainer}
      ListHeaderComponent={ListHeaderComponent}
      ListFooterComponent={ListFooterComponent}
      ListEmptyComponent={ListEmptyComponent}
      onScroll={onScroll}
      scrollEventThrottle={scrollEventThrottle}
      refreshControl={
        typeof onRefresh === 'function' ? (
          <RefreshControl
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            tintColor={colors?.primary || '#FF1493'}
            colors={[colors?.primary || '#FF1493']}
          />
        ) : undefined
      }
    />
  );
}

const cardStyles = StyleSheet.create({
  listContainer: {
    paddingHorizontal: 8,
    paddingBottom: 24,
  },
  card: {
    width: '100%',
    borderRadius: 20,
    borderWidth: 1,
    paddingTop: 12,
    paddingHorizontal: 10,
    paddingBottom: 12,
    position: 'relative',
    alignItems: 'center',
  },
  topBadgesRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  distanceBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  avatarWrapper: {
    marginTop: 22,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleAvatar: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#F1F5F9',
  },
  activeDot: {
    position: 'absolute',
    bottom: 2,
    right: 4,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  cardInfo: {
    width: '100%',
    marginTop: 8,
    alignItems: 'flex-start',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  providerName: {
    fontSize: 14,
    fontWeight: '800',
    flexShrink: 1,
  },
  professionText: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 10,
  },
  ratingValue: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 3,
  },
  bulletDot: {
    fontSize: 12,
    color: '#94A3B8',
    marginHorizontal: 4,
  },
  reviewCount: {
    fontSize: 12,
    fontWeight: '500',
  },
  actionButton: {
    width: '100%',
    paddingVertical: 9,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
});