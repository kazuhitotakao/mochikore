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
            // D-223：最後に追加した人・名前かメモを変えた人。退会したら null にし、持ち物は残す。
            // この列を足す前からある持ち物は null のまま（誰が足したか分からないので、表示名を出さない）
            $table->foreignId('edited_by')->nullable()->after('memo')->constrained('users')->nullOnDelete();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->dropConstrainedForeignId('edited_by');
        });
    }
};
