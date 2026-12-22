import { useLocalSearchParams } from 'expo-router';
import Editor from '@/app/(authenticated)/(business)/cards/campaign/[campaignId]';
import { CampaignDraftWizard } from '@/components/business-web/CampaignDraftWizard.web';
import { WebCampaignQuickReview } from '@/components/business-web/WebCampaignQuickReview.web';
import { WebManagementSurface } from '@/components/business-web/WebManagementSurface';
import { WebWinbackCampaignSetup } from '@/components/business-web/WebWinbackCampaignSetup.web';
import { useActiveBusiness } from '@/hooks/useActiveBusiness';

export default function WebCampaignEditor() {
  const { campaignId, template, businessId, goal, review } =
    useLocalSearchParams<{
      campaignId?: string;
      template?: string;
      businessId?: string;
      goal?: string;
      review?: string;
    }>();
  const { activeBusinessId } = useActiveBusiness();
  return (
    <WebManagementSurface>
      {campaignId === 'new' && template === 'winback' ? (
        <WebWinbackCampaignSetup
          key={String(activeBusinessId)}
          requestedBusinessId={businessId}
        />
      ) : campaignId === 'new' ? (
        <CampaignDraftWizard
          key={String(activeBusinessId)}
          initialGoal={goal}
          requestedBusinessId={businessId}
        />
      ) : review === '1' && campaignId ? (
        <WebCampaignQuickReview
          key={JSON.stringify([activeBusinessId, campaignId])}
          campaignId={campaignId}
          requestedBusinessId={businessId}
        />
      ) : (
        <Editor />
      )}
    </WebManagementSurface>
  );
}
