import { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth, RoleSlug, hasRole } from "../../context/AuthContext";
import { tx } from "../../i18n";

interface RoleGuardProps {
  children: ReactNode;
  requiredRoles: RoleSlug[];
}

export default function RoleGuard({ children, requiredRoles }: RoleGuardProps) {
  const { currentUser, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-primary-500"></div>
          <p className="mt-4 text-gray-600">{tx("Vérification des permissions...")}</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <Navigate to="/signin" replace />;
  }

  const isManagedLabUser = currentUser && requiredRoles.includes('LAB_MANAGER') && currentUser.primaryRole !== 'LAB_MANAGER' && currentUser.serviceResponsabilites?.some((responsibility) =>
    responsibility?.service?.name?.toLowerCase().includes('laboratoire'),
  );

  if (!requiredRoles.some(role=>hasRole(currentUser,role)) && !isManagedLabUser) {
    // Rôle non autorisé, rediriger vers le dashboard
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
