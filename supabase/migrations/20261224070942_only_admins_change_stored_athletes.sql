DROP POLICY "Officials can delete athletes" ON "public"."athlete";

DROP POLICY "Officials can update athletes" ON "public"."athlete";

CREATE POLICY "Admins can delete athletes" ON "public"."athlete"
  FOR DELETE
  TO "authenticated"
  USING (private.is_association_member(association_id, as_admin => true));

CREATE POLICY "Admins can update athletes" ON "public"."athlete"
  FOR UPDATE
  TO "authenticated"
  USING (private.is_association_member(association_id, as_admin => true))
  WITH CHECK (private.is_association_member(association_id, as_admin => true));
