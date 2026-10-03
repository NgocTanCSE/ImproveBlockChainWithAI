"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Search, Plus, Filter, MoreVertical, Building2, ShieldCheck, ShieldAlert } from "lucide-react";
import { fetchOrganizations, type Organization } from "@/lib/api";

export default function OrganizationsPage() {
  const [search, setSearch] = useState("");
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchOrganizations().then(data => {
      setOrganizations(data.items);
    }).catch(() => {
      setOrganizations([]);
    }).finally(() => {
      setLoading(false);
    });
  }, []);

  const filteredOrgs = organizations.filter(org => 
    org.name.toLowerCase().includes(search.toLowerCase()) || 
    org.slug.toLowerCase().includes(search.toLowerCase())
  );

  const orgs = loading ? [] : filteredOrgs;

  return (
    <div className="space-y-6    duration-700">
      {loading && (
        <div className="text-center py-12">
          <p className="text-text-muted">Loading organizations...</p>
        </div>
      )}
      {!loading && (
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-text-primary tracking-tight">Organization Management</h1>
            <p className="text-text-muted mt-1">Manage multi-tenant banking and exchange partners.</p>
          </div>
          <Button className="bg-accent-green  text-text-primary font-bold">
            <Plus className="mr-2 h-4 w-4" /> Add New Tenant
          </Button>
        </div>
      )}

      <div className="flex gap-4 mb-6">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-primary" />
          <Input 
            placeholder="Search by name or slug..." 
            className="pl-10 bg-bg-elevated border-border-weak text-text-primary"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Button variant="outline" className="border-border-weak text-text-secondary">
          <Filter className="mr-2 h-4 w-4" /> Filter
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {orgs.map((org) => (
          <Card key={org.id} className="bg-bg-elevated border-border-weak hover:border-border-weak transition-all group">
            <CardHeader className="pb-4">
              <div className="flex justify-between items-start">
                <div className="h-12 w-12 rounded-none bg-bg-elevated flex items-center justify-center text-text-secondary group-hover:bg-bg-elevated group-hover:text-text-primary transition-colors">
                  <Building2 className="h-6 w-6" />
                </div>
                <Button variant="ghost" size="icon" className="text-text-primary">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </div>
              <div className="mt-4">
                <CardTitle className="text-xl text-text-primary">{org.name}</CardTitle>
                <CardDescription className="text-text-primary font-mono text-xs">ID: {org.slug}</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-text-muted">Status</span>
                  <Badge className={org.is_active ? 'bg-bg-elevated text-text-secondary border-accent-green/15' : 'bg-bg-elevated text-text-secondary border-accent-red/15'}>
                    {org.is_active ? 'ACTIVE' : 'INACTIVE'}
                  </Badge>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-text-muted">Contact</span>
                  <span className="text-text-secondary text-xs">{org.contact_email || 'No email'}</span>
                </div>
                <Button variant="secondary" className="w-full mt-2 bg-bg-elevated hover:bg-bg-elevated text-text-secondary border-none">
                  View Analytics
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
        {!loading && orgs.length === 0 && (
          <div className="col-span-3 text-center py-12 text-text-primary">
            No organizations found. Add one to get started.
          </div>
        )}
      </div>
    </div>
  );
}
