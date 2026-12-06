package com.dvault.admin;
import com.dvault.user.UserAccount;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class AdminServiceTest {
    AdminRepository repo=mock(AdminRepository.class); AdminService service=new AdminService(repo);
    @Test void rejectsSelfSuspensionWithoutMutation() { assertThrows(AdminException.class,()->service.status(1L,1L,UserAccount.Status.SUSPENDED)); verifyNoInteractions(repo); }
    @Test void reportsMissingUser() { assertThrows(AdminException.class,()->service.status(1L,2L,UserAccount.Status.SUSPENDED)); }
    @Test void updatesRequestedAccount() { when(repo.setStatus(2L,UserAccount.Status.ACTIVE)).thenReturn(1); service.status(1L,2L,UserAccount.Status.ACTIVE); verify(repo).setStatus(2L,UserAccount.Status.ACTIVE); }
    @Test void rejectsUnboundedPagination() { assertThrows(AdminException.class,()->service.list(-1,10)); assertThrows(AdminException.class,()->service.list(0,101)); verifyNoInteractions(repo); }
}
