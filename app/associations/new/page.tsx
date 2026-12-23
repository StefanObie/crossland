import { CreateAssociationForm } from "@/components/associations/create-association-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function NewAssociationPage() {
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle className="text-2xl">Create association</CardTitle>
        <CardDescription>
          An association runs leagues and manages its own athletes. You&apos;ll
          be its admin.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <CreateAssociationForm />
      </CardContent>
    </Card>
  );
}
