import { View, Text, TouchableOpacity, ScrollView, Image, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { KinGuardianLogo } from '../../src/components/KinGuardianLogo';
import {
  ChevronLeft,
  MessageCircle,
  Pill,
  Watch,
  Sparkles,
  Stethoscope,
  ArrowRight
} from 'lucide-react-native';
import { useTheme } from '../../src/hooks/useTheme';

const founderImage = require('../../assets/founder-kalyan.jpg');
const teamPranjalImage = require('../../assets/team-pranjal.jpg');

export default function AboutScreen() {
  const router = useRouter();
  const { isDark, colors } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  const pillars = [
    {
      title: 'Daily Check-Ins',
      desc: "Simple, gentle daily questions capture your parents' mood, energy, and any health concerns they might otherwise forget or hesitate to mention on a weekly call.",
      icon: MessageCircle,
      accent: '#16a34a'
    },
    {
      title: 'Medication Tracking',
      desc: 'Every medication taken is logged clearly, giving families and local caregivers confidence that daily regimens stay on track.',
      icon: Pill,
      accent: '#007aff'
    },
    {
      title: 'Wearable Health Insights',
      desc: 'Continuous data from wearable devices adds objective, real-time context to how your parents are doing day to day.',
      icon: Watch,
      accent: '#f59e0b'
    },
    {
      title: 'AI-Powered Care Intelligence',
      desc: 'Our AI analyzes check-ins, medication logs, and wearable trends together to spot subtle patterns early—and notifies family members promptly whenever a concern needs attention.',
      icon: Sparkles,
      accent: '#8b5cf6'
    }
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, width: '100%' }}>
      {/* Top Header */}
      <View
        style={{
          width: '100%',
          backgroundColor: colors.card,
          borderBottomWidth: 1,
          borderBottomColor: colors.borderSubtle,
          paddingHorizontal: isMobile ? 16 : 24,
          paddingVertical: 16,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}
      >
        <TouchableOpacity
          onPress={() => router.replace('/(auth)/landing')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <ChevronLeft size={20} color="#007aff" />
          <KinGuardianLogo size={34} borderRadius={10} />
          <Text style={{ fontSize: 18, fontWeight: '900', color: colors.text }}>KinGuardian</Text>
        </TouchableOpacity>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TouchableOpacity
            onPress={() => router.push('/(auth)/sign-in')}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: colors.border
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Sign In</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/(auth)/sign-up')}
            style={{
              paddingHorizontal: 16,
              paddingVertical: 8,
              borderRadius: 10,
              backgroundColor: '#007aff'
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: '700', color: '#ffffff' }}>
              Start Free Trial
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView style={{ flex: 1, width: '100%' }} contentContainerStyle={{ paddingBottom: 80 }}>
        {/* Hero / Mission */}
        <View
          style={{
            width: '100%',
            paddingVertical: isMobile ? 40 : 60,
            paddingHorizontal: isMobile ? 18 : 24,
            backgroundColor: isDark ? '#0b1220' : '#f8fafc',
            borderBottomWidth: 1,
            borderBottomColor: colors.borderSubtle,
            alignItems: 'center'
          }}
        >
          <Text
            style={{
              fontSize: 12,
              fontWeight: '800',
              color: '#007aff',
              textTransform: 'uppercase',
              letterSpacing: 1.5,
              marginBottom: 12
            }}
          >
            About KinGuardian • Our Mission
          </Text>
          <Text
            style={{
              fontSize: isMobile ? 28 : 40,
              fontWeight: '900',
              color: colors.text,
              textAlign: 'center',
              maxWidth: 860,
              letterSpacing: -0.7
            }}
          >
            "Be there for your parents, even when you're far away."
          </Text>
          <Text
            style={{
              fontSize: isMobile ? 15 : 17,
              color: colors.textSecondary,
              textAlign: 'center',
              maxWidth: 740,
              marginTop: 16,
              lineHeight: 26
            }}
          >
            Built by a Doctor, Pharmacist, and AI Engineer who lived the distance — uniting clinical
            insight, thoughtful AI, and seamless coordination between adult children abroad, aging
            parents, and local caregivers in India.
          </Text>
        </View>

        {/* Story Section */}
        <View
          style={{
            width: '100%',
            maxWidth: 1040,
            alignSelf: 'center',
            paddingHorizontal: isMobile ? 18 : 24,
            paddingTop: 44,
            gap: 28
          }}
        >
          <View
            style={{
              backgroundColor: colors.card,
              borderRadius: 22,
              padding: isMobile ? 20 : 32,
              borderWidth: 1,
              borderColor: colors.border,
              gap: 14
            }}
          >
            <Text style={{ fontSize: isMobile ? 21 : 26, fontWeight: '900', color: colors.text }}>
              The Phone Call Every Child Living Abroad Knows
            </Text>
            <Text style={{ fontSize: 15, color: colors.textSecondary, lineHeight: 25 }}>
              If you live thousands of miles away from your parents, you know the rhythm of the
              weekend phone call. For many years while living in Boston, my weekends revolved around
              those calls home to India. We talked about the week, what they had for lunch or
              dinner, and the small moments of everyday life. When I asked about their health, the
              answer was almost always reassuring and almost always brief. Like most parents, they
              didn't want to worry me from across an ocean, so any real health concerns were brushed
              over lightly, leaving me with very little visibility into how they were truly doing.
            </Text>
            <Text style={{ fontSize: 15, color: colors.textSecondary, lineHeight: 25 }}>
              And then there were the other calls, the ones that came on a Tuesday afternoon or a
              Thursday night. Whenever my phone rang outside our usual weekend routine, my heart
              sank. In those few seconds before picking up, panic set in: Has something happened? Is
              everyone okay?
            </Text>
            <Text style={{ fontSize: 15, color: colors.textSecondary, lineHeight: 25 }}>
              Millions of Non-Resident Indians (NRIs) carry that same quiet weight every single day.
              We build lives and careers abroad while our parents age back home, caught between
              wanting to respect their independence and fearing we won't know when they need us
              most.
            </Text>
          </View>

          {/* Born from Personal Experience */}
          <View
            style={{
              backgroundColor: isDark ? 'rgba(0, 122, 255, 0.08)' : '#eff6ff',
              borderRadius: 22,
              padding: isMobile ? 20 : 32,
              borderWidth: 1,
              borderColor: isDark ? 'rgba(0, 122, 255, 0.25)' : '#bfdbfe',
              gap: 12
            }}
          >
            <Text style={{ fontSize: isMobile ? 20 : 24, fontWeight: '900', color: colors.text }}>
              Born from Personal Experience. Built with Clinical and AI Precision
            </Text>
            <Text style={{ fontSize: 15, color: colors.textSecondary, lineHeight: 25 }}>
              KinGuardian was born out of that exact gap between love and visibility. As a licensed
              physician, a pharmacist, and a computer programmer specializing in artificial
              intelligence, I realized that caring for aging parents from afar didn't have to rely
              on guesswork and brief weekend check-ins. The problem wasn't a lack of care, it was a
              lack of continuous, meaningful context.
            </Text>
            <Text style={{ fontSize: 15, color: colors.textSecondary, lineHeight: 25 }}>
              I built KinGuardian to give families around the world what I wished I had during my
              many years in Boston: a calm, reliable window into their parents' daily well-being, so
              family conversations can go back to being about connection rather than worry.
            </Text>
          </View>

          {/* How KinGuardian Bridges the Distance */}
          <View style={{ gap: 16 }}>
            <Text
              style={{
                fontSize: isMobile ? 22 : 28,
                fontWeight: '900',
                color: colors.text,
                textAlign: 'center'
              }}
            >
              How KinGuardian Bridges the Distance
            </Text>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                gap: 16
              }}
            >
              {pillars.map((p, idx) => {
                const Icon = p.icon;
                return (
                  <View
                    key={idx}
                    style={{
                      width: isMobile ? '100%' : '48.5%',
                      backgroundColor: colors.card,
                      borderRadius: 20,
                      padding: 22,
                      borderWidth: 1,
                      borderColor: colors.border,
                      gap: 10
                    }}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      <Icon size={22} color={p.accent} />
                    </View>
                    <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>
                      {p.title}
                    </Text>
                    <Text style={{ fontSize: 14, color: colors.textSecondary, lineHeight: 22 }}>
                      {p.desc}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Meet the Founder */}
          <View
            style={{
              backgroundColor: colors.card,
              borderRadius: 24,
              padding: isMobile ? 20 : 32,
              borderWidth: 1,
              borderColor: colors.border,
              flexDirection: isMobile ? 'column' : 'row',
              alignItems: 'center',
              gap: 28
            }}
          >
            <Image
              source={founderImage}
              style={{
                width: isMobile ? 160 : 200,
                height: isMobile ? 160 : 200,
                borderRadius: 24,
                backgroundColor: '#e2e8f0'
              }}
              resizeMode="cover"
            />
            <View style={{ flex: 1, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Stethoscope size={16} color="#007aff" />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '800',
                    color: '#007aff',
                    textTransform: 'uppercase',
                    letterSpacing: 1
                  }}
                >
                  Meet the Founder
                </Text>
              </View>
              <Text style={{ fontSize: 26, fontWeight: '900', color: colors.text }}>
                Dr. Kalyan Kalwa
              </Text>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#16a34a' }}>
                Licensed Physician • Pharmacist • AI Software Engineer
              </Text>
              <Text style={{ fontSize: 14.5, color: colors.textSecondary, lineHeight: 23 }}>
                Dr. Kalyan Kalwa is a licensed physician, pharmacist, and AI software engineer who
                spent many years living in Boston, USA. Combining deep clinical knowledge with
                hands-on expertise in artificial intelligence, he founded KinGuardian to solve the
                real-world challenge he lived through himself — helping families across borders look
                after their parents with clarity, dignity, and confidence.
              </Text>
            </View>
          </View>

          {/* Third-Person Story & Founder Note */}
          <View
            style={{
              backgroundColor: colors.card,
              borderRadius: 22,
              padding: isMobile ? 20 : 32,
              borderWidth: 1,
              borderColor: colors.border,
              gap: 14
            }}
          >
            <Text style={{ fontSize: isMobile ? 20 : 24, fontWeight: '900', color: colors.text }}>
              Our Story
            </Text>
            <Text style={{ fontSize: 15, color: colors.textSecondary, lineHeight: 25 }}>
              KinGuardian began with a feeling familiar to millions of Non-Resident Indians living
              abroad. During his many years in Boston, founder Dr. Kalyan Kalwa looked forward to
              his regular weekend phone calls with his parents in India. They talked about meals,
              daily routines, and family news—yet whenever health came up, the updates were brief
              and reassuring, offering little real visibility into how they were truly doing. And
              whenever the phone rang on a weekday, the immediate reaction wasn't excitement, but
              panic that something had gone wrong.
            </Text>
            <Text style={{ fontSize: 15, color: colors.textSecondary, lineHeight: 25 }}>
              Guided by the mission to help you "be there for your parents, even when you're far
              away," KinGuardian connects adult children abroad, aging parents, and local caregivers
              in India, replacing constant worry with clarity and peace of mind.
            </Text>
          </View>

          {/* Engineering & Product Leadership */}
          <View
            style={{
              backgroundColor: colors.card,
              borderRadius: 24,
              padding: isMobile ? 20 : 34,
              borderWidth: 1,
              borderColor: colors.border,
              flexDirection: isMobile ? 'column' : 'row',
              alignItems: isMobile ? 'center' : 'flex-start',
              gap: 28
            }}
          >
            {/* Photo + name block (matches Dr. Kalyan layout) */}
            <View style={{ alignItems: 'center', gap: 10 }}>
              <Image
                source={teamPranjalImage}
                style={{
                  width: isMobile ? 150 : 190,
                  height: isMobile ? 150 : 190,
                  borderRadius: 24,
                  backgroundColor: '#e2e8f0'
                }}
                resizeMode="cover"
              />
              <View style={{ alignItems: 'center' }}>
                <Text style={{ fontSize: 18, fontWeight: '900', color: colors.text }}>
                  Pranjal Chirmade
                </Text>
                <Text
                  style={{ fontSize: 12, fontWeight: '700', color: '#007aff', textAlign: 'center' }}
                >
                  AI Software Engineer
                </Text>
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '600',
                    color: '#16a34a',
                    textAlign: 'center'
                  }}
                >
                  Full-Stack Developer
                </Text>
              </View>
            </View>

            {/* Story + CTA (mirrors Dr. Kalyan's right column) */}
            <View style={{ flex: 1, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Sparkles size={16} color="#007aff" />
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '800',
                    color: '#007aff',
                    textTransform: 'uppercase'
                  }}
                >
                  Engineering KinGuardian From the Ground Up
                </Text>
              </View>
              <Text style={{ fontSize: 14.5, color: colors.textSecondary, lineHeight: 23 }}>
                Pranjal Chirmade architected KinGuardian's entire cross-border mobile and web
                platform — from real-time Google Health Connect wearable telemetry sync and
                automated WhatsApp family care loops to the Gemini AI clinical assistant that
                answers complex health questions in plain English, any time of day.
              </Text>
              <Text style={{ fontSize: 14.5, color: colors.textSecondary, lineHeight: 23 }}>
                Building on a passion for AI and human-centered design, Pranjal ensures that every
                NRI family gets a calm, reliable window into their parents' daily well-being — so
                conversations go back to being about connection, not worry.
              </Text>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 6 }}>
                <TouchableOpacity
                  onPress={() => router.push('/(auth)/sign-up')}
                  style={{
                    backgroundColor: isDark ? 'rgba(0,122,255,0.16)' : '#eff6ff',
                    paddingHorizontal: 18,
                    paddingVertical: 11,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: isDark ? 'rgba(0,122,255,0.35)' : '#bfdbfe',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6
                  }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#007aff' }}>
                    Try KinGuardian Free
                  </Text>
                  <ArrowRight size={15} color="#007aff" />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Bottom CTA */}
          <View
            style={{
              backgroundColor: '#007aff',
              borderRadius: 22,
              padding: isMobile ? 24 : 36,
              alignItems: 'center',
              gap: 14
            }}
          >
            <Text
              style={{
                fontSize: isMobile ? 22 : 28,
                fontWeight: '900',
                color: '#ffffff',
                textAlign: 'center'
              }}
            >
              Ready to Replace Worry with Peace of Mind?
            </Text>
            <View
              style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}
            >
              <TouchableOpacity
                onPress={() => router.push('/(auth)/sign-up')}
                style={{
                  backgroundColor: '#ffffff',
                  paddingHorizontal: 22,
                  paddingVertical: 13,
                  borderRadius: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#007aff' }}>
                  Start 14-Day Free Trial
                </Text>
                <ArrowRight size={16} color="#007aff" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push('/(auth)/devices')}
                style={{
                  backgroundColor: 'rgba(255,255,255,0.18)',
                  paddingHorizontal: 22,
                  paddingVertical: 13,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: 'rgba(255,255,255,0.4)'
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#ffffff' }}>
                  Browse Wearable Devices
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
