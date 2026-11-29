import { NextRequest } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth/clerk";
import { GitHubImportService } from "@/lib/services/githubImportService";
import { apiSuccess, handleApiError } from "@/lib/api/response";

const RepoContextSchema = z.object({
  repoUrl: z.string().min(3, "Enter a GitHub repository URL or owner/repo.").max(300),
});

export async function POST(req: NextRequest) {
  try {
    await getAuthenticatedUser(req);
    const body = await req.json();
    const { repoUrl } = RepoContextSchema.parse(body);

    const summary = await GitHubImportService.fetchPublicRepoContext(repoUrl);
    return apiSuccess({ repoContext: summary });
  } catch (error) {
    return handleApiError(error);
  }
}
