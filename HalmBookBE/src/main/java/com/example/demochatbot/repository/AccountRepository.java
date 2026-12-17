package com.example.demochatbot.repository;

import com.example.demochatbot.model.Account;
import com.example.demochatbot.enums.Role;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface AccountRepository extends JpaRepository<Account, Integer> {

    Optional<Account> findByUsername(String username);

    // Explicit projection avoids parsing the legacy identifier account_id as a nested property.
    @Query("select count(a) > 0 from Account a where a.role = :role")
    boolean existsByRole(@Param("role") Role role);

}
