import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { KinGuardianLogo } from '../../src/components/KinGuardianLogo';

export default function PrivacyScreen() {
  const router = useRouter();

  const sections = [
    {
      title: '1. Information We Collect & Explicit Consent',
      body: 'KinGuardian collects account details (name, email, city, country, and phone number), parent health profile metadata (age, blood group, medication schedules), and biometric telemetry (blood pressure, heart rate, steps, sleep, and glucose) strictly with explicit consent from the enrolled parent and family coordinator. Parents may pause or revoke telemetry sharing at any time.'
    },
    {
      title: '2. How We Use Health & Family Data',
      body: 'Health information is used solely to coordinate elder care between family members abroad, aging parents in India, and designated local caregivers—including daily wellness digests, medication reminders, anomaly alerts, and physician-ready summaries. We never sell, rent, or monetize personal or medical data for advertising, data brokering, or insurance underwriting.'
    },
    {
      title: '3. AI Clinical Translation & Third-Party Processing',
      body: 'When you use Ask KinGuardian AI, de-identified or scoped clinical context (such as recent blood pressure readings and user questions) is processed via encrypted APIs to generate plain-language guidance. Automated WhatsApp notifications are dispatched only to verified family or caregiver numbers configured in your care circle.'
    },
    {
      title: '4. Security, Encryption & Regulatory Alignment',
      body: 'All data in transit is protected using TLS 1.3 encryption, and stored records are encrypted at rest (AES-256) with strict workspace isolation between family accounts. Our architecture is designed in alignment with HIPAA safeguards and India’s Digital Personal Data Protection (DPDP) Act, 2023.'
    },
    {
      title: '5. Data Retention, Access & Deletion Rights',
      body: 'You retain full ownership of your family’s health records. You may export summaries (including HL7 FHIR R4 JSON), update profile fields, or request complete deletion of your account and all associated clinical logs at any time. Verified deletion requests are completed within 7 business days.'
    },
    {
      title: '6. Cross-Border Transfers & Grievance Officer',
      body: 'Because KinGuardian serves NRI families across the US, UK, Canada, UAE, and Singapore caring for parents in India, encrypted synchronization may occur across regional cloud infrastructure. For privacy inquiries, data export, or deletion requests, contact our Privacy & Grievance Officer at support@kinguardian.com.'
    }
  ];

  return (
    <View style={{ flex: 1, backgroundColor: '#ffffff', width: '100%' }}>
      <View
        style={{
          width: '100%',
          backgroundColor: '#ffffff',
          borderBottomWidth: 1,
          borderBottomColor: '#f1f5f9',
          paddingHorizontal: 24,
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
          <Text style={{ fontSize: 18, fontWeight: '900', color: '#0f172a' }}>KinGuardian</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={{ flex: 1, width: '100%' }} contentContainerStyle={{ paddingBottom: 80 }}>
        <View
          style={{
            width: '100%',
            maxWidth: 860,
            alignSelf: 'center',
            paddingHorizontal: 24,
            paddingVertical: 48
          }}
        >
          <Text style={{ fontSize: 32, fontWeight: '900', color: '#0f172a', marginBottom: 8 }}>
            Privacy Policy
          </Text>
          <Text style={{ fontSize: 13, color: '#94a3b8', marginBottom: 28 }}>
            Last updated: December 2026 • HIPAA &amp; India DPDP Act Aligned
          </Text>

          <View style={{ gap: 24 }}>
            {sections.map((sec, idx) => (
              <View key={idx}>
                <Text style={{ fontSize: 18, fontWeight: '800', color: '#0f172a', marginBottom: 8 }}>
                  {sec.title}
                </Text>
                <Text style={{ fontSize: 14.5, color: '#475569', lineHeight: 24 }}>
                  {sec.body}
                </Text>
              </View>
            ))}

            <View
              style={{
                marginTop: 12,
                padding: 18,
                backgroundColor: '#f8fafc',
                borderRadius: 14,
                borderWidth: 1,
                borderColor: '#e2e8f0'
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#0f172a', marginBottom: 4 }}>
                Contact Privacy &amp; Grievance Team
              </Text>
              <Text style={{ fontSize: 13, color: '#64748b', lineHeight: 20 }}>
                Email: support@kinguardian.com • Response SLA: Within 48 hours
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
