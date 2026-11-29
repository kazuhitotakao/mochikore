<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('packing_list_items', function (Blueprint $table) {
            // D-130：checked_by（最後にチェックを付けた人）の1つ前。previous_checked_at と組で持ち、
            // 付けてから1分以内に外したときに、日時と一緒に付ける前の人へ戻す。退会したら null
            $table->foreignId('previous_checked_by')->nullable()->after('checked_by')->constrained('users')->nullOnDelete();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->dropConstrainedForeignId('previous_checked_by');
        });
    }
};
