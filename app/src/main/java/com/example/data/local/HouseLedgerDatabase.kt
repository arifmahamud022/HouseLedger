package com.example.data.local

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

@Dao
interface HouseLedgerDao {
    @Query("SELECT COUNT(*) FROM member_accounts")
    fun observeAccountCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM member_accounts")
    suspend fun getAccountCount(): Int

    @Query("SELECT * FROM households ORDER BY createdAtMillis ASC")
    fun observeHouseholds(): Flow<List<HouseholdEntity>>

    @Query("SELECT * FROM households WHERE id = :householdId LIMIT 1")
    suspend fun getHouseholdById(householdId: String): HouseholdEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertHousehold(household: HouseholdEntity)

    @Update
    suspend fun updateHousehold(household: HouseholdEntity)

    @Query("SELECT * FROM member_accounts WHERE householdId = :householdId ORDER BY active DESC, fullName ASC")
    fun observeMembers(householdId: String): Flow<List<MemberAccountEntity>>

    @Query("SELECT * FROM member_accounts WHERE householdId = :householdId ORDER BY active DESC, fullName ASC")
    suspend fun getMembersOnce(householdId: String): List<MemberAccountEntity>

    @Query("SELECT * FROM member_accounts WHERE id = :memberId LIMIT 1")
    fun observeMemberById(memberId: String): Flow<MemberAccountEntity?>

    @Query("SELECT * FROM member_accounts WHERE id = :memberId LIMIT 1")
    suspend fun getMemberById(memberId: String): MemberAccountEntity?

    @Query("SELECT * FROM member_accounts WHERE emailNormalized = :emailNormalized LIMIT 1")
    suspend fun getMemberByEmail(emailNormalized: String): MemberAccountEntity?

    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertMember(member: MemberAccountEntity)

    @Update
    suspend fun updateMember(member: MemberAccountEntity)

    @Query("SELECT * FROM transactions WHERE householdId = :householdId ORDER BY effectiveDate DESC, createdAtMillis DESC")
    fun observeTransactions(householdId: String): Flow<List<TransactionEntity>>

    @Query("SELECT * FROM transactions WHERE id = :transactionId LIMIT 1")
    suspend fun getTransactionById(transactionId: String): TransactionEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertTransaction(tx: TransactionEntity)

    @Update
    suspend fun updateTransaction(tx: TransactionEntity)

    @Query("SELECT * FROM transaction_requests WHERE householdId = :householdId ORDER BY createdAtMillis DESC")
    fun observeRequests(householdId: String): Flow<List<RequestEntity>>

    @Query("SELECT * FROM transaction_requests WHERE id = :requestId LIMIT 1")
    suspend fun getRequestById(requestId: String): RequestEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertRequest(request: RequestEntity)

    @Update
    suspend fun updateRequest(request: RequestEntity)

    @Query("SELECT * FROM notifications WHERE householdId = :householdId ORDER BY createdAtMillis DESC")
    fun observeNotifications(householdId: String): Flow<List<NotificationEntity>>

    @Query("SELECT * FROM notifications WHERE id = :notificationId LIMIT 1")
    suspend fun getNotificationById(notificationId: String): NotificationEntity?

    @Query("SELECT * FROM notifications WHERE householdId = :householdId")
    suspend fun getNotificationsOnce(householdId: String): List<NotificationEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertNotification(notification: NotificationEntity)

    @Update
    suspend fun updateNotification(notification: NotificationEntity)

    @Query("SELECT * FROM audit_logs WHERE householdId = :householdId ORDER BY createdAtMillis DESC")
    fun observeAuditLogs(householdId: String): Flow<List<AuditLogEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAuditLog(log: AuditLogEntity)
}

@Database(
    entities = [
        HouseholdEntity::class,
        MemberAccountEntity::class,
        TransactionEntity::class,
        RequestEntity::class,
        NotificationEntity::class,
        AuditLogEntity::class
    ],
    version = 1,
    exportSchema = false
)
@TypeConverters(LedgerRoomConverters::class)
abstract class HouseLedgerDatabase : RoomDatabase() {
    abstract fun dao(): HouseLedgerDao

    companion object {
        @Volatile
        private var INSTANCE: HouseLedgerDatabase? = null

        fun getInstance(context: Context): HouseLedgerDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    HouseLedgerDatabase::class.java,
                    "houseledger_local.db"
                ).build().also { INSTANCE = it }
            }
        }
    }
}
